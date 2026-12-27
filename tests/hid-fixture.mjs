// Shared by the Node bridge tests and a fresh browser profile via addInitScript.
export function installHid({ catalog = [], initial = [] } = {}) {
  class FakeDevice extends EventTarget {
    constructor(model) {
      super();
      this.config = model;
      Object.assign(this, model.board);
      this.collections = [{ usagePage: this.usagePage, usage: this.usage }];
      this.rate = 0;
      this.rateWrites = [];
      if (this.protocol === "SayoV2") {
        this.records = model.keys.map((key, i) => {
          const record = new Uint8Array(56);
          const view = new DataView(record.buffer);
          record[0] = 1;
          for (const [offset, n] of [
            [4, 1000 + 2000 * i],
            [6, 3000],
            [8, 1800],
            [10, 1800],
          ])
            view.setUint16(offset, n, true);
          record[21] = key.code;
          record[30] = 0x4f;
          return record;
        });
        this.options = new Uint8Array(38);
        this.options.set([0x40, 8], 4);
        this.options.set([4, 12, 5, 60], 8);
        this.options.set([0, 1, 0, 3, 11, 0, 200, 0], 20);
        this.options.set([2, 4, 20, 120, 30, 120], 32);
        this.lamps = this.records.map((r) => {
          const lamp = r.slice();
          lamp.fill(0, 16);
          lamp.set([23, 45, 67], 20);
          lamp[52] = 86;
          return lamp;
        });
        this.sensors = [];
        this.writes = [];
        this.packets = [];
      }
      this.profile = 0;
      this.profileCount = 4;
      this.profiles = Array.from({ length: 4 }, (_, i) => `Профиль ${i + 1}`);
      this.systemMode = 0;
      this.layerProfiles = Array.from({ length: 4 }, () =>
        Array.from({ length: 4 }, () => model.keys.map((key) => key.code)),
      );
      this.layers = this.layerProfiles[0];
      this.advanced = new Map();
      this.ledProfiles = Array.from({ length: 4 }, () =>
        Array.from({ length: 126 }, () => [255, 255, 255, 0]),
      );
      this.lowerProfiles = this.ledProfiles.map((profile) => profile.map((v) => v.slice()));
      this.leds = this.ledProfiles[0];
      this.lower = this.lowerProfiles[0];
      this.calibrating = false;
      this.travel = new Map();
      this.commits = [];
      this.effects = 20;
      this.strip = Array.from({ length: 38 }, () => [0, 0, 0, 0]);
      this.colors = new Map();
      this.pending = new Map();
      this.frame = 0;
      this.sleep = 5;
      this.shake = 1;
      this.macros = new Map();
      this.pages = new Map();
      this.commands = [];
    }
    async open() {
      this.opened = true;
    }
    async close() {
      this.opened = false;
    }
    switchProfile(profile) {
      this.profile = profile;
      this.layers = this.layerProfiles[this.sharedLayers ? 0 : profile];
      this.leds = this.ledProfiles[this.sharedLights ? 0 : profile];
      this.lower = this.lowerProfiles[this.sharedLights ? 0 : profile];
    }
    sayo(id, packet) {
      const large = this.dualReports ? id === 0x22 : this.collections[0].usagePage === 0xff12;
      if (!this.opened || id !== (large ? 0x22 : 0x21) || packet.length !== (large ? 1023 : 63))
        throw Error("Invalid Sayo frame");
      const frame = Uint8Array.of(id, ...packet);
      const view = new DataView(frame.buffer);
      const sum = () => {
        let n = 0;
        for (let i = 0; i < frame.length; i += 2) if (i !== 2) n += view.getUint16(i, true);
        return n & 0xffff;
      };
      if (view.getUint16(2, true) !== sum()) throw Error("Checksum");
      const cmd = frame[6],
        i = frame[7],
        length = view.getUint16(4, true) - 4;
      this.commands.push(cmd);
      this.packets.push({ cmd, echo: frame[1], length });
      let payload = [];
      if (cmd === 0 && !length) {
        payload = [this.modelCode ?? this.boardId, 0, this.version ?? 31, 0];
        if (this.analog) payload.push(...Array(8).fill(0), 1, 2, 3, 16, 17, this.analog, 21);
        if (this.firstAck) {
          this.firstAck = false;
          payload = [];
        }
        if (this.emptyInfo) payload = [];
      } else if (cmd === 0x15 && i === 1) {
        this.depthHeader = Array.from(frame.slice(0, 8));
        if (this.shortDepthAckOnce || this.alwaysAck || this.ackBeforeDepth) {
          this.shortDepthAckOnce = false;
          frame.fill(0, 8);
          view.setUint16(4, 0x4004, true);
          view.setUint16(2, sum(), true);
          if (this.headerOnly && large) frame.copyWithin(2, 0, 2);
          const response = new Event("inputreport");
          response.reportId = id;
          response.data = new DataView(frame.slice().buffer, 1);
          queueMicrotask(() => this.dispatchEvent(response));
          if (!this.ackBeforeDepth) return;
        }
        if (
          this.depthQueryRequiresPoll &&
          (frame[1] !== 0x12 || length !== 1 || frame[8] !== 0)
        ) {
          frame.fill(0, 8);
          view.setUint16(4, 0x4004, true);
          view.setUint16(2, sum(), true);
          const response = new Event("inputreport");
          response.reportId = id;
          response.data = new DataView(frame.buffer, 1);
          queueMicrotask(() => this.dispatchEvent(response));
          return;
        }
        payload = this.shortDepth ? [0, 25, 0] : [0, 0, 0xe2, 4, 0, 0];
      } else if (cmd === 2 && this.analog && !length) {
        payload = new Uint8Array(42);
        const sys = new DataView(payload.buffer);
        sys.setUint16(12, 0x8089, true);
        sys.setUint16(14, this.sysPid ?? 9, true);
        sys.setUint32(18, 144000000, true);
        sys.setUint32(34, 6000000, true);
      } else if (cmd === 3 && this.analog) {
        if (length) {
          this.writes.push(cmd);
          this.options = frame.slice(8, 8 + length);
        } else payload = this.options;
      } else if (cmd === 16 || (this.analog && (cmd === 17 || cmd === this.analog))) {
        const list = cmd === 16 ? this.records : cmd === 17 ? this.lamps : this.sensors;
        if (!list[i]) {
          const data = new Uint8Array(cmd === 20 ? 16 : 24);
          if (cmd === 20) data.set([31, 1, 30, 25, 2, 3, 4, 5, 17, 18, 19, 20, 21, 22, 23, 24]);
          else {
            data.set([1, 2, 3, 4, 5, 6, 7, 8, 80, 1, 19, 27]);
            for (const [j, v] of [1500, 1250, 100, 150, 200, 250].entries())
              new DataView(data.buffer).setUint16(12 + 2 * j, v, true);
          }
          new DataView(data.buffer).setUint16(cmd === 20 ? 12 : 2, i === 1 ? 1250 : 0, true);
          list[i] = data;
        }
        if (!length) {
          if (cmd === 20 || cmd === 28) list[i][0]++;
          payload = list[i];
        } else if (length === list[i].length) {
          this.writes.push(cmd);
          if (!this.ignoreWrite) list[i] = frame.slice(8, 8 + length);
        } else throw Error("Bad record size");
      } else if (cmd === 0x0d && !length) this.commits.push(cmd);
      else throw Error("Unexpected Sayo command");
      frame.fill(0, 8);
      frame.set(payload, 8);
      view.setUint16(4, 4 + payload.length, true);
      if (cmd === 0 && this.firstStatus) {
        this.firstStatus = false;
        frame.fill(0, 8);
        view.setUint16(4, 0x4004, true);
      }
      view.setUint16(2, this.corrupt ? 0 : sum(), true);
      if (this.headerOnly && large) frame.copyWithin(2, 0, 2);
      this.hook?.({ cmd, index: i, echo: frame[1], frame, length });
      const response = new Event("inputreport");
      response.reportId = id;
      response.data = new DataView(frame.buffer, 1);
      queueMicrotask(() => this.dispatchEvent(response));
    }
    async sendReport(id, packet) {
      if (this.protocol === "SayoV2") return this.sayo(id, packet);
      if (!this.opened || id !== 0 || packet.length !== 64) throw Error("Invalid HID report");
      this.commands.push(packet[0] * 256 + packet[1]);
      const a = packet.slice();
      const view = new DataView(a.buffer);
      const [group, command, x, y] = packet;
      switch (group * 256 + command) {
        case 0x0102:
          a[2] = 1;
          view.setUint32(4, this.boardId);
          break;
        case 0x0101:
          a[2] = 1;
          a[3] = 3;
          break;
        case 0x0203:
          if (x === 2) {
            this.switchProfile(y);
          }
          if (x === 1) a[3] = this.profile;
          if (x === 0) a[3] = this.profileCount;
          if (x === 3) {
            a[3] = y;
            a.fill(0, 4, 36);
            const name = new TextEncoder().encode(this.profiles[y] || "");
            a.set(name.slice(0, 32), 4);
          }
          if (x === 4) {
            const end = packet.subarray(4, 36).indexOf(0);
            this.profiles[y] = new TextDecoder().decode(packet.subarray(4, end < 0 ? 36 : 4 + end));
          }
          break;
        case 0x0204:
          if (x === 1) a[3] = this.systemMode;
          if (x === 2) this.systemMode = y;
          break;
        case 0x0206:
          this.calibrating = x === 0;
          break;
        case 0x0205:
          if (x === 0) a.set([6, 0, 1, 2, 3, 4, 5], 3);
          if (x === 1) a[3] = this.rate;
          if (x === 2) {
            this.rateWrites.push(y);
            if (!this.ignoreWrite) this.rate = y;
            if (this.unplugOnRate) {
              const index = hid.devices.indexOf(this);
              hid.remove(index);
              setTimeout(() => hid.plug(0, { rate: y, rateWrites: this.rateWrites }), 60);
            }
          }
          break;
        case 0x020a:
          a[3] = Number(!!this.dual);
          break;
        case 0x0212:
          if (this.split === undefined) a[1] = 255;
          else a[3] = 1;
          break;
        case 0x1307:
          if (x === 1) a[3] = +this.split;
          else if (!this.ignoreWrite) this.split = !!y;
          break;
        case 0x020d:
          if (x === 1) view.setUint16(3, this.sleep, true);
          else this.sleep = view.getUint16(3, true);
          break;
        case 0x0210:
          if (x === 1) a[3] = this.shake;
          else this.shake = y;
          break;
        case 0x020e:
          a[3] = 16;
          view.setUint16(4, 960, true);
          break;
        case 0x0701:
          if (this.macros.has(x)) a.set(this.macros.get(x), 3);
          break;
        case 0x0702:
          this.macros.set(x, packet.slice(3));
          break;
        case 0x0703:
          if (this.pages.has(x * 256 + y)) a.set(this.pages.get(x * 256 + y), 4);
          break;
        case 0x0704:
          if (!this.ignorePage) this.pages.set(x * 256 + y, packet.slice(4));
          break;
        case 0x0207:
          a[3] = this.fixedSwitch ? 2 : 0;
          break;
        case 0x020c:
          a[3] = 1;
          break;
        case 0x0208:
          if (this.effects) a.set([2, 0, this.effects, 6, 15, 1, 5, 1, 38], 3);
          break;
        case 0x0305:
          for (const key of this.config.keys) if (key.row === x) a[3 + 2 * key.col] = 1;
          break;
        case 0x0301:
          for (const [i, key] of this.config.keys.entries())
            if (key.row === y)
              view.setUint16(4 + key.col * 2, this.layers[x]?.[i] ?? key.code, true);
          break;
        case 0x0303:
          for (const [i, key] of this.config.keys.entries())
            if (key.row === y && key.col === packet[4])
              view.setUint16(5, this.layers[x]?.[i] ?? key.code, true);
          break;
        case 0x0304:
          for (const [i, key] of this.config.keys.entries())
            if (key.row === y && key.col === packet[4])
              this.layers[packet[2]][i] = packet[5] | (packet[6] << 8);
          break;
        case 0x0401:
          if (this.travel.has(x * 32 + y)) a.set(this.travel.get(x * 32 + y), 4);
          else
            for (const [i, n] of [
              [5, 1500],
              [7, 1500],
              [9, 250],
              [11, 150],
              [13, 150],
              [21, 12464],
              [23, 3390],
              [25, 20100],
            ])
              view.setUint16(i, n, true);
          break;
        case 0x0402:
          this.travel.set(x * 32 + y, a.slice(4));
          break;
        case 0x0403:
          if (x === 1 && y === 2) view.setUint16(8, this.depth ?? 1150, true);
          if (x === 2) {
            for (const [i, key] of this.config.keys.entries())
              if (key.row === y)
                view.setUint16(
                  4 + key.col * 2,
                  this.calibrating && !this.pauseCalibration ? 2 : 1,
                  true,
                );
          }
          if (x === 0) {
            for (const [i, key] of this.config.keys.entries())
              if (key.row === y) view.setUint16(4 + key.col * 2, 2400 + key.col, true);
          }
          break;
        case 0x1303:
        case 0x0503: {
          const list = x ? (group === 19 ? this.lower : this.strip) : this.leds;
          const ready = this.pending.get(group * 65536 + x * 256 + y);
          if (ready && ready.wait-- === 0) {
            this.pending.delete(group * 65536 + x * 256 + y);
            for (let i = 0; i < 15 && y * 15 + i < list.length; i++)
              list[y * 15 + i] = Array.from(ready.bytes.slice(4 + i * 4, 8 + i * 4));
          }
          this.frame++;
          for (let i = 0; i < 15; i++) {
            const color = list[y * 15 + i];
            a.set(
              !color ? [1, 2, this.frame, 255] : color[3] ? color : [1, this.frame, 2, 0],
              4 + i * 4,
            );
          }
          break;
        }
        case 0x1304:
        case 0x0504:
          if (!this.ignoreLeds)
            this.pending.set(group * 65536 + x * 256 + y, { wait: 1, bytes: packet.slice() });
          break;
        case 0x0601: {
          const rec = this.advanced.get(x * 32 + y);
          if (rec) a.set(rec, 4);
          else a.fill(0, 4, 64);
          break;
        }
        case 0x0602: {
          const rec = packet.slice(4);
          this.advanced.set(x * 32 + y, rec);
          break;
        }
        case 0x0501:
          a.set(this.colors.get(x * 2 + y) ?? (y === 0 ? [3, 0, 35, 25, 0, 3] : []), 4);
          break;
        case 0x0502:
          this.colors.set(x * 2 + y, packet.slice(4));
          break;
        case 0x0202:
          this.commits.push(x);
          (this.commitSlots ??= []).push(this.profile);
          break;
        default:
          throw Error("Unexpected HID request");
      }
      if (group === 5 && command === 3 && y === 1) {
        const stale = new Event("inputreport");
        const previous = a.slice();
        previous[3] = 0;
        stale.reportId = 0;
        stale.data = new DataView(previous.buffer);
        queueMicrotask(() => this.dispatchEvent(stale));
      }
      const report = new Event("inputreport");
      report.reportId = 0;
      report.data = view;
      queueMicrotask(() => this.dispatchEvent(report));
    }
  }

  const hid = new EventTarget();
  Object.defineProperty(navigator, "hid", { value: hid });
  hid.create = (config, extra) => Object.assign(new FakeDevice(config), extra);
  hid.devices = initial.map(({ model, ...extra }) => hid.create(catalog[model], extra));
  hid.requests = 0;
  hid.scans = 0;
  hid.getDevices = async () => {
    hid.scans++;
    return [...hid.devices];
  };
  hid.requestDevice = async ({ filters }) => {
    hid.filters = filters;
    hid.requests++;
    if (!hid.grant) return [];
    if (hid.grant.index !== undefined) return [hid.devices[hid.grant.index]];
    const device = hid.create(catalog[hid.grant.model]);
    hid.devices.push(device);
    return [device];
  };
  hid.plug = (model, extra) => {
    const device = hid.create(catalog[model], extra);
    hid.devices.push(device);
    hid.dispatchEvent(Object.assign(new Event("connect"), { device }));
    return device;
  };
  hid.remove = (index) => {
    const [device] = hid.devices.splice(index, 1);
    hid.dispatchEvent(Object.assign(new Event("disconnect"), { device }));
  };
  return hid;
}
