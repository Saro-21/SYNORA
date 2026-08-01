"""
MLOps Custom Training & Fine-Tuning Pipeline for YOLOv11 Infrastructure Issues
"""

import os
from ultralytics import YOLO

def train_model(
    data_yaml: str = "dataset.yaml",
    epochs: int = 50,
    imgsz: int = 640,
    batch: int = 16,
    model_version: str = "yolov11n.pt"
):
    print(f"🚀 Starting YOLOv11 Fine-Tuning Pipeline for SYNORA...")
    print(f"📦 Model Base: {model_version} | Epochs: {epochs} | Image Size: {imgsz}")
    
    model = YOLO(model_version)
    
    # Run dataset training
    results = model.train(
        data=data_yaml,
        epochs=epochs,
        imgsz=imgsz,
        batch=batch,
        name="synora_yolov11_civic_v1",
        project="runs/detect",
        save=True
    )
    
    print("✅ Training completed! Exporting optimized model weights...")
    model.export(format="onnx")
    print("🎉 Exported to ONNX runtime format successfully.")

if __name__ == "__main__":
    import argparse
    parser = argparse.ArgumentParser(description="SYNORA YOLOv11 Trainer")
    parser.add_argument("--data", type=str, default="dataset.yaml", help="Path to Roboflow/YOLO dataset.yaml")
    parser.add_argument("--epochs", type=int, default=50, help="Number of training epochs")
    args = parser.parse_args()
    
    if os.path.exists(args.data):
        train_model(data_yaml=args.data, epochs=args.epochs)
    else:
        print(f"⚠️ Dataset configuration {args.data} not found. Place your dataset YAML in yolo_service/")
