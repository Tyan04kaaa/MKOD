"""Print public SparkLink sensor tables for manual review, without connecting to USB."""
import json
import time
import urllib.parse
import urllib.request


def curves(data):
    if isinstance(data, list):
        for entry in data:
            yield from curves(entry)
    elif isinstance(data, dict):
        if all(isinstance(data.get(k), int) for k in ("axis_id", "axis_range_max", "axis_coefficient")):
            yield (data["axis_id"], data["axis_range_max"], data["axis_coefficient"])
        for value in data.values():
            yield from curves(value)


if __name__ == "__main__":
    for board, pid in (("00300009", "3009"), ("00300007", "3007")):
        params = urllib.parse.urlencode(dict(board_id=board, vid="1ca6", pid=pid, t=int(time.time()*1000)))
        url = "https://api.sparklinkplayjoy.com/api/v1/getAxisListV3?" + params
        try:
            with urllib.request.urlopen(url, timeout=15) as result:
                data = json.loads(result.read(2_000_000))
            rows = sorted(set(curves(data)))
            print(board, "curves", len(rows))
            for i in range(0, len(rows), 10):
                print(board, json.dumps(rows[i:i+10],separators=(",",":")))
            if not rows and isinstance(data, dict):
                print("No supported curves returned. API status", repr(data.get("code"))[:20])
        except (OSError, ValueError) as exc:
            print(board, "unavailable", type(exc).__name__, getattr(exc, "code", ""))
