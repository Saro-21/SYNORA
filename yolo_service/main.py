"""
SYNORA — YOLOv11 FastAPI Inference Microservice
Port: 8000
Provides REST endpoints for high-speed Computer Vision detections.
"""
import os
import io
import time
import numpy as np
import cv2
from PIL import Image
from fastapi import FastAPI, File, UploadFile, Query, HTTPException, Form
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel
from typing import List, Optional

from model_engine import YOLOEngine, TARGET_CLASSES

app = FastAPI(
    title="SYNORA YOLOv11 Vision Service",
    description="High-speed AI-Powered Civic Infrastructure Inspection API",
    version="1.0.0"
)

# Enable CORS for Express backend & React Frontend
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Global YOLO Model Instance
yolo_engine = YOLOEngine(model_path="yolov11n.pt", conf_thresh=0.25)

class HealthResponse(BaseModel):
    status: str
    engine: str
    device: str
    target_classes: List[str]

@app.get("/health", response_model=HealthResponse)
def health_check():
    return {
        "status": "online",
        "engine": "YOLOv11 Ultralytics",
        "device": yolo_engine.device,
        "target_classes": TARGET_CLASSES
    }

@app.post("/predict/image")
async def predict_image(
    file: UploadFile = File(...),
    confidence: Optional[float] = Query(0.25, ge=0.01, le=1.0)
):
    """
    Accepts an uploaded image file, runs YOLOv11 object detection,
    and returns bounding boxes, categories, and confidence scores.
    """
    if not file.content_type.startswith("image/"):
        raise HTTPException(status_code=400, detail="Uploaded file must be an image.")

    try:
        contents = await file.read()
        image = Image.open(io.BytesIO(contents)).convert("RGB")
        image_np = cv2.cvtColor(np.array(image), cv2.COLOR_RGB2BGR)

        yolo_engine.set_confidence(confidence)
        result = yolo_engine.detect_image(image_np)
        return {
            "success": True,
            "filename": file.filename,
            **result
        }
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Inference error: {str(e)}")

@app.post("/predict/frame")
async def predict_frame(
    file: UploadFile = File(...),
    confidence: Optional[float] = Query(0.25, ge=0.01, le=1.0)
):
    """
    Optimized endpoint for video stream & CCTV camera frames.
    """
    return await predict_image(file=file, confidence=confidence)

if __name__ == "__main__":
    import uvicorn
    uvicorn.run("main:app", host="0.0.0.0", port=8000, reload=True)
