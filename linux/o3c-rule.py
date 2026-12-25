"""Print udev access rules only for identified O3C USB configuration interfaces."""
from pathlib import Path
import re
import sys


def rules(root):
    interfaces = set()
    for entry in root.glob("hidraw*/device"):
        device = entry.resolve()
        if not device.name.upper().startswith("0003:8089:0009."):
            continue
        descriptor = (device / "report_descriptor").read_bytes()
        # Match a vendor application collection, never a normal keyboard collection.
        if not descriptor.startswith((
            bytes.fromhex("06 12 ff 09 02 a1 01"),
            bytes.fromhex("06 11 ff 09 01 a1 01"),
        )):
            continue
        number = (device.parent / "bInterfaceNumber").read_text().strip()
        if re.fullmatch(r"[0-9a-fA-F]{2}", number):
            interfaces.add(number.lower())
    for number in sorted(interfaces):
        yield (
            'SUBSYSTEM=="hidraw", KERNEL=="hidraw*", ATTRS{idVendor}=="8089", '
            'ATTRS{idProduct}=="0009", IMPORT{builtin}="usb_id", '
            f'ENV{{ID_USB_INTERFACE_NUM}}=="{number}", TAG+="uaccess"'
        )


if __name__ == "__main__":
    result = list(rules(Path("/sys/class/hidraw")))
    if not result:
        sys.exit("Конфигурационный интерфейс O3C не найден. Правило не создано.")
    print(*result, sep="\n")
