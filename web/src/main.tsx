import { createRoot } from "react-dom/client";
import Gate from "./Gate";
import "./style.css";
createRoot(document.getElementById("root")!).render(<Gate />);
if (import.meta.env.PROD && "serviceWorker" in navigator)
  navigator.serviceWorker.register("/sw.js").catch(console.error);
