import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import * as FS from "../files/FilesystemService";
import "./PaintApp.css";

type Tool = "pen" | "eraser";
type Point = { x: number; y: number };

export function PaintApp() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const drawing = useRef(false);
  const previous = useRef<Point | null>(null);
  const history = useRef<string[]>([]);
  const [tool, setTool] = useState<Tool>("pen");
  const [color, setColor] = useState("#202b38");
  const [size, setSize] = useState(5);
  const [canUndo, setCanUndo] = useState(false);
  const [status, setStatus] = useState("Ready");

  useEffect(() => {
    const canvas = canvasRef.current;
    const context = canvas?.getContext("2d");
    if (!canvas || !context) return;
    context.fillStyle = "#ffffff";
    context.fillRect(0, 0, canvas.width, canvas.height);
  }, []);

  const snapshot = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    history.current = [...history.current.slice(-14), canvas.toDataURL("image/png")];
    setCanUndo(history.current.length > 0);
  };
  const point = (event: ReactPointerEvent<HTMLCanvasElement>): Point => {
    const canvas = event.currentTarget;
    const bounds = canvas.getBoundingClientRect();
    return { x: (event.clientX - bounds.left) * canvas.width / bounds.width, y: (event.clientY - bounds.top) * canvas.height / bounds.height };
  };
  const start = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    const canvas = event.currentTarget;
    const context = canvas.getContext("2d");
    if (!context) return;
    event.preventDefault();
    snapshot();
    drawing.current = true;
    previous.current = point(event);
    try { canvas.setPointerCapture(event.pointerId); } catch { /* Pointer capture is optional. */ }
    context.beginPath();
    context.arc(previous.current.x, previous.current.y, Math.max(1, size / 2), 0, Math.PI * 2);
    context.fillStyle = tool === "eraser" ? "#ffffff" : color;
    context.fill();
  };
  const draw = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    if (!drawing.current || !previous.current) return;
    const context = event.currentTarget.getContext("2d");
    if (!context) return;
    event.preventDefault();
    const next = point(event);
    context.beginPath();
    context.moveTo(previous.current.x, previous.current.y);
    context.lineTo(next.x, next.y);
    context.strokeStyle = tool === "eraser" ? "#ffffff" : color;
    context.lineWidth = tool === "eraser" ? size * 3 : size;
    context.lineCap = "round";
    context.lineJoin = "round";
    context.stroke();
    previous.current = next;
  };
  const stop = () => { drawing.current = false; previous.current = null; };
  const undo = () => {
    const canvas = canvasRef.current;
    const context = canvas?.getContext("2d");
    const previousImage = history.current.pop();
    if (!canvas || !context || !previousImage) return;
    const image = new Image();
    image.onload = () => { context.clearRect(0, 0, canvas.width, canvas.height); context.drawImage(image, 0, 0); };
    image.src = previousImage;
    setCanUndo(history.current.length > 0);
    setStatus("Last stroke undone.");
  };
  const clear = () => {
    const canvas = canvasRef.current;
    const context = canvas?.getContext("2d");
    if (!canvas || !context) return;
    snapshot();
    context.fillStyle = "#ffffff";
    context.fillRect(0, 0, canvas.width, canvas.height);
    setStatus("Canvas cleared.");
  };
  const exportPng = async (saveToFiles: boolean) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, "image/png"));
    if (!blob) { setStatus("Could not create the PNG image."); return; }
    const filename = "Drawing-" + new Date().toISOString().replace(/[:.]/g, "-") + ".png";
    if (saveToFiles) {
      try {
        await FS.writeBinary("/Pictures/" + filename, blob, "image/png");
        setStatus("Saved to Files / Pictures.");
      } catch (error) { setStatus(error instanceof Error ? error.message : "Could not save drawing."); }
    } else {
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url; anchor.download = filename; anchor.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1200);
      setStatus("PNG exported.");
    }
  };

  return <div className="webos-paint">
    <header className="webos-paint-toolbar">
      <div className="webos-paint-tools">
        <button type="button" className={tool === "pen" ? "active" : ""} onClick={() => setTool("pen")}>✎ Pen</button>
        <button type="button" className={tool === "eraser" ? "active" : ""} onClick={() => setTool("eraser")}>▱ Eraser</button>
        <label>Color <input type="color" value={color} onChange={event => { setColor(event.target.value); setTool("pen"); }} /></label>
        <label>Size <input type="range" min="1" max="36" value={size} onChange={event => setSize(Number(event.target.value))} /><output>{size}px</output></label>
      </div>
      <div className="webos-paint-actions">
        <button type="button" onClick={undo} disabled={!canUndo}>Undo</button>
        <button type="button" onClick={clear}>Clear</button>
        <button type="button" onClick={() => void exportPng(true)}>Save to Files</button>
        <button type="button" className="primary" onClick={() => void exportPng(false)}>Export PNG</button>
      </div>
    </header>
    <div className="webos-paint-canvas-wrap">
      <canvas ref={canvasRef} width={1200} height={760} aria-label="Drawing canvas" onPointerDown={start} onPointerMove={draw} onPointerUp={stop} onPointerCancel={stop} />
    </div>
    <footer className="webos-paint-status"><span>{status}</span><span>1200 × 760 · PNG</span></footer>
  </div>;
}
