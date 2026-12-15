"""Runs on the PLANT PC when the backend is in the cloud.

Reads the PLC (read only) and sends the readings to the server every 5 seconds (PUSH_EVERY).
    backend/.env : SERVER_URL, INGEST_KEY (same as on the server), MODBUS_HOST, MODBUS_PORT, MODBUS_UNIT
    modbus_map.json : your PLC register addresses
    python gateway.py
"""
import asyncio
import json
import logging
import urllib.request
from pathlib import Path

import config
import sources

log = logging.getLogger("gateway")
NEEDED = {"running", "hz", "amps", "auto", "tonnes_total"}


def send(server, reading):
    request = urllib.request.Request(f"{server}/api/ingest/plc", json.dumps(reading).encode(),
                                     {"Content-Type": "application/json", "X-Ingest-Key": config.INGEST_KEY})
    urllib.request.urlopen(request, timeout=5).close()


async def run(server, mapping, rounds=None):
    from pymodbus.client import AsyncModbusTcpClient

    client = AsyncModbusTcpClient(config.MODBUS_HOST, port=config.MODBUS_PORT, timeout=2)
    while rounds is None or rounds > 0:
        try:
            if not client.connected:
                await client.connect()
            reading = await sources.read_plc(client, mapping)
        except Exception as error:  # nothing is sent, so the app shows the PLC as offline
            log.warning("PLC: %s", error)
            client.close()
        else:
            try:
                await asyncio.to_thread(send, server, reading)
            except OSError as error:
                log.warning("Server: %s", error)
        if rounds is not None:
            rounds -= 1
        await asyncio.sleep(float(config.env("PUSH_EVERY", "5")))
    client.close()


def main():
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(message)s")
    server = config.env("SERVER_URL").rstrip("/")
    if not server.startswith(("https://", "http://localhost", "http://127.0.0.1")):
        raise SystemExit("SERVER_URL must start with https:// (the key must not travel unprotected)")
    if not config.INGEST_KEY:
        raise SystemExit("Set INGEST_KEY in .env (same value as on the server)")
    mapping = {k: v for k, v in json.loads(Path(config.MODBUS_MAP).read_text()).items() if not k.startswith("_")}
    if NEEDED - mapping.keys():
        raise SystemExit(f"modbus_map.json is missing: {', '.join(sorted(NEEDED - mapping.keys()))}")
    log.info("Sending PLC readings to %s", server)
    asyncio.run(run(server, mapping))


if __name__ == "__main__":
    main()
