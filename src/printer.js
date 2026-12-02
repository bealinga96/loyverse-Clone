import { CapacitorThermalPrinter as P } from 'capacitor-thermal-printer';
P.addListener('discoverDevices', (r) => {
  window.dispatchEvent(new CustomEvent('printers', { detail: r.devices || [] }));
});
window.Printer = {
  scan: () => P.startScan(),
  connect: (address) => P.connect({ address }),
  // lines: [{t:'text', a:'left|center|right', b:true}]
  async print(lines) {
    let j = P.begin();
    for (const l of lines) j = j.align(l.a || 'left')[l.b ? 'bold' : 'clearFormatting']().text(l.t + '\n');
    return j.clearFormatting().feed(3).write();
  }
};
