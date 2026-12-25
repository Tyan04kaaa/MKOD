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
      }
      this.profile = 0;
      this.profileCount = 4;
      this.profiles = Array.from({ length: 4 }, (_, i) => `Профиль ${i + 1}`);
      this.systemMode = 0;
      this.layers = Array.from({ length: 4 }, () => model.keys.map((key) => key.code));
      this.advanced = new Map();
      this.leds = Array.from({ length: 126 }, () => [255, 255, 255, 0]);
      this.calibrating = false;
      this.travel = new Map();
      this.commits = [];
      this.effects = 20;
      this.commands = [];
    }
    async open() {
      this.opened = true;
    }
    async close() {
      this.opened = false;
    }
    sayo(id, packet) {
      const large = this.collections[0].usagePage === 0xff12;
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
      let payload = [];
      if (cmd === 0x00 && !length) payload = [this.boardId, 0, 31, 0];
      else if (cmd === 0x15 && i === 1 && length === 1) {
        this.depthHeader = Array.from(frame.slice(0, 8));
        payload = [0, 0, 0xe2, 4, 0, 0];
      } else if (cmd === 0x10 && !length) payload = this.records[i];
      else if (cmd === 0x10 && length === 56) {
        if (!this.ignoreWrite) this.records[i] = frame.slice(8, 64);
      } else if (cmd === 0x0d && !length) this.commits.push(cmd);
      else throw Error("Unexpected Sayo command");
      frame.fill(0, 8);
      frame.set(payload, 8);
      view.setUint16(4, 4 + payload.length, true);
      view.setUint16(2, this.corrupt ? 0 : sum(), true);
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
          if (x === 2) this.profile = y;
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
            this.profiles[y] = new TextDecoder().decode(
              packet.subarray(4, end < 0 ? 36 : 4 + end),
            );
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
        case 0x020c:
          a[3] = 1;
          break;
        case 0x0208:
          a[3] = this.effects ? 1 : 0;
          a[5] = this.effects;
          break;
        case 0x0305:
          for (const key of this.config.keys) if (key.row === x) a[3 + 2 * key.col] = 1;
          break;
        case 0x0301:
          for (const [i, key] of this.config.keys.entries())
            if (key.row === y) view.setUint16(4 + key.col * 2, this.layers[x]?.[i] ?? key.code, true);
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
              [23, 3500],
            ])
              view.setUint16(i, n, true);
          break;
        case 0x0402:
          this.travel.set(x * 32 + y, a.slice(4));
          break;
        case 0x0403:
          if (x === 1 && y === 2) view.setUint16(8, 1150, true);
          if (x === 2) {
            for (const [i, key] of this.config.keys.entries())
              if (key.row === y)
                view.setUint16(4 + key.col * 2, this.calibrating && !this.pauseCalibration ? 2 : 1, true);
          }
          if (x === 0) {
            for (const [i, key] of this.config.keys.entries())
              if (key.row === y) view.setUint16(4 + key.col * 2, 2400 + key.col, true);
          }
          break;
        case 0x0503:
          for (let i = 0; i < 15; i++) {
            const rec = this.leds[y * 15 + i];
            if (rec) a.set(rec, 4 + i * 4);
          }
          break;
        case 0x0504:
          for (let i = 0; i < 15; i++) {
            const idx = y * 15 + i;
            if (idx < this.leds.length) this.leds[idx] = Array.from(packet.slice(4 + i * 4, 8 + i * 4));
          }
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
          if (y === 0) a.set([3, 0, 35, 25, 0, 3], 4);
          break;
        case 0x0202:
          this.commits.push(x);
          break;
        default:
          throw Error("Unexpected HID request");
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
