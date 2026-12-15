"""Template: reads the camera, runs your YOLO model, sends the result to the backend.

    pip install opencv-python ultralytics requests
    set CAMERA_URL, MODEL_PATH, SERVER_URL, INGEST_KEY, then:  python ai_agent.py

Change CLASS_TO_STATE so that it matches the class names of YOUR model.
"""
import os
import time

import cv2
import requests
from ultralytics import YOLO

# model class name -> feeder state shown in the app. The first match in this order wins.
CLASS_TO_STATE = {
    "blocked": "BLOCKED",
    "big_rock": "BIG ROCK",
    "full": "FULL",
    "partial": "PARTIALLY FULL",
    "empty": "EMPTY",
}

SERVER = os.environ.get("SERVER_URL", "http://127.0.0.1:8000").rstrip("/")
EVERY = float(os.environ.get("SEND_EVERY", "5"))  # seconds; fewer sends = lower cloud cost
HEADERS = {"X-Ingest-Key": os.environ["INGEST_KEY"]}


def main():
    model = YOLO(os.environ["MODEL_PATH"])
    camera = cv2.VideoCapture(os.environ["CAMERA_URL"])
    last_sent = 0.0
    while True:
        ok, frame = camera.read()
        if not ok:  # nothing is sent, so the app shows the camera as offline
            camera.release()
            time.sleep(3)
            camera = cv2.VideoCapture(os.environ["CAMERA_URL"])
            continue
        if time.time() - last_sent < EVERY:  # keep reading so the stream stays current
            continue
        last_sent = time.time()

        result = model(frame, verbose=False)[0]
        found = [(result.names[int(b.cls)], float(b.conf) * 100) for b in result.boxes]
        state = next(((s, max(c for n, c in found if n == name))
                      for name, s in CLASS_TO_STATE.items() if any(n == name for n, _ in found)), None)

        picture = result.plot()
        height, width = picture.shape[:2]
        if width > 640:
            picture = cv2.resize(picture, (640, int(height * 640 / width)))
        jpeg = cv2.imencode(".jpg", picture, [cv2.IMWRITE_JPEG_QUALITY, 70])[1].tobytes()

        try:
            requests.post(f"{SERVER}/api/ingest/frame", data=jpeg, headers=HEADERS, timeout=3).raise_for_status()
            if state:  # no known class in view: send nothing rather than guess
                requests.post(f"{SERVER}/api/ingest/ai", headers=HEADERS, timeout=3, json={
                    "feeder": state[0], "confidence": round(state[1], 1),
                    "detections": [{"label": n[:40], "confidence": round(c, 1)} for n, c in found[:50]],
                }).raise_for_status()
        except requests.RequestException as error:
            print("Server:", error)


if __name__ == "__main__":
    main()
