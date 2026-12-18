import * as React from "react";
import { createRoot } from "react-dom/client";
import { followTheme } from "../theme";
import { CanvasEditor } from "./CanvasEditor";
import "./canvas.css";

followTheme();
createRoot(document.getElementById("root")!).render(<CanvasEditor />);
