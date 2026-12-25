// Shared by the Node bridge tests and a fresh browser profile via addInitScript.
export function installHid({ catalog = [], initial = [] } = {}) {
  class FakeDevice extends EventTarget {
    constructor(model) {
      super();
      this.config = model;
      Object.assign(this, model.board);
      this.collections = [{ usagePage: 0xffb0, usage: 1 }];
      this.profile = 0;
      this.travel = new Map();
      this.commits = [];
      this.profileCount = 4;
      this.effects = 20;
      this.commands = [];
    }
    async open() {
      this.opened = true;
    }
    async close() {
      this.opened = false;
    }
    async sendReport(id, packet) {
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
          a[3] = x === 0 ? this.profileCount : x === 1 ? this.profile : y;
          break;
        case 0x0205:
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
          for (const key of this.config.keys)
            if (key.row === y) view.setUint16(4 + key.col * 2, key.code, true);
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
              [23, 3500],
            ])
              view.setUint16(i, n, true);
          break;
        case 0x0402:
          this.travel.set(x * 32 + y, a.slice(4));
          break;
        case 0x0403:
          if (y === 2) view.setUint16(8, 1150, true);
          break;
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
  hid.getDevices = async () => [...hid.devices];
  hid.requestDevice = async () => {
    hid.requests++;
    if (!hid.grant) return [];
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
