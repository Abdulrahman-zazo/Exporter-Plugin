"use strict";
(() => {
  var __defProp = Object.defineProperty;
  var __defNormalProp = (obj, key, value) => key in obj ? __defProp(obj, key, { enumerable: true, configurable: true, writable: true, value }) : obj[key] = value;
  var __publicField = (obj, key, value) => __defNormalProp(obj, typeof key !== "symbol" ? key + "" : key, value);

  // src/shared/messages.ts
  var VIDEO_SCALES = [0.5, 0.75, 1, 1.5, 2, 3, 4];
  var NATIVE_GIF_FPS = [8, 12, 15, 24, 30];
  var VIDEO_FPS = [12, 24, 30, 60];
  var MAX_NODES = 200;
  var SETTINGS_KEY = "trend-export:settings:v1";

  // src/code.ts
  figma.showUI(__html__, { width: 380, height: 640, themeColors: true, title: "Trend Export" });
  var motionSupported = true;
  function post(msg) {
    figma.ui.postMessage(msg);
  }
  function errorText(e) {
    if (e instanceof Error) return e.message;
    return String(e);
  }
  var PluginError = class extends Error {
    constructor(code, message) {
      super(message);
      __publicField(this, "code", code);
    }
  };
  function isFrameLike(node) {
    return node.type === "FRAME" || node.type === "COMPONENT" || node.type === "INSTANCE" || node.type === "COMPONENT_SET";
  }
  function readAnim(node) {
    if (!motionSupported) return null;
    try {
      const timelines = node.timelines;
      if (!timelines) {
        motionSupported = false;
        return null;
      }
      let duration = 0;
      for (const t of timelines) if (t.duration > duration) duration = t.duration;
      if (!(duration > 0)) return null;
      const frame = node.parent && node.parent.type === "PAGE" && isFrameLike(node) ? node : node.getTopLevelFrame();
      if (!frame) return null;
      return { frameId: frame.id, frameName: frame.name, width: frame.width, height: frame.height, duration };
    } catch (e) {
      if (/not a supported API/i.test(errorText(e))) motionSupported = false;
      return null;
    }
  }
  function describe(node) {
    const box = "absoluteBoundingBox" in node ? node.absoluteBoundingBox : null;
    const parent = node.parent;
    return {
      id: node.id,
      name: node.name,
      type: node.type,
      width: box ? box.width : "width" in node ? node.width : 0,
      height: box ? box.height : "height" in node ? node.height : 0,
      x: box ? box.x : "x" in node ? node.x : 0,
      y: box ? box.y : "y" in node ? node.y : 0,
      layerIndex: parent ? parent.children.indexOf(node) : 0,
      anim: readAnim(node)
    };
  }
  function sendSelection() {
    const selection = figma.currentPage.selection;
    const nodes = selection.slice(0, MAX_NODES).map(describe);
    post({
      type: "selection",
      fileName: figma.root.name,
      motionSupported,
      truncated: selection.length > MAX_NODES,
      nodes
    });
  }
  async function getExportable(id) {
    const node = await figma.getNodeByIdAsync(id);
    if (!node || node.type === "PAGE" || node.type === "DOCUMENT" || !("exportAsync" in node)) {
      throw new PluginError("not-found", "Layer not found. It may have been deleted.");
    }
    return node;
  }
  function pick(allowed, value, label) {
    if (allowed.indexOf(value) === -1) {
      throw new PluginError("failed", `Unsupported ${label}: ${value}`);
    }
    return value;
  }
  async function exportAnimation(req) {
    var _a, _b;
    const node = await getExportable(req.nodeId);
    const frame = node.parent && node.parent.type === "PAGE" ? node : node.getTopLevelFrame();
    if (!frame) throw new PluginError("no-animation", "This layer is not inside a top-level frame.");
    const constraint = { type: "SCALE", value: pick(VIDEO_SCALES, req.scale, "scale") };
    try {
      if (req.format === "GIF") {
        const loopCount = Math.max(0, Math.min(1e3, Math.round((_a = req.loopCount) != null ? _a : 0)));
        return await frame.exportAsync({ format: "GIF", fps: pick(NATIVE_GIF_FPS, req.fps, "frame rate"), loopCount, constraint });
      }
      const fps = pick(VIDEO_FPS, req.fps, "frame rate");
      const quality = (_b = req.quality) != null ? _b : "HIGH";
      if (req.format === "WEBM") return await frame.exportAsync({ format: "WEBM", fps, quality, constraint });
      return await frame.exportAsync({ format: "MP4", fps, quality, constraint });
    } catch (e) {
      const text = errorText(e);
      if (/not a supported API|not available/i.test(text)) throw new PluginError("unsupported", text);
      if (/animat/i.test(text)) throw new PluginError("no-animation", text);
      throw e;
    }
  }
  async function handle(req) {
    try {
      switch (req.type) {
        case "export-image": {
          const node = await getExportable(req.nodeId);
          const bytes = await node.exportAsync({ format: "PNG", constraint: req.constraint });
          post({ type: "result", requestId: req.requestId, bytes });
          break;
        }
        case "export-pdf": {
          const node = await getExportable(req.nodeId);
          const bytes = await node.exportAsync({ format: "PDF" });
          post({ type: "result", requestId: req.requestId, bytes });
          break;
        }
        case "export-animation": {
          const bytes = await exportAnimation(req);
          post({ type: "result", requestId: req.requestId, bytes });
          break;
        }
        case "load-settings": {
          const settings = await figma.clientStorage.getAsync(SETTINGS_KEY);
          post({ type: "result", requestId: req.requestId, settings });
          break;
        }
      }
    } catch (e) {
      post({
        type: "error",
        requestId: req.requestId,
        code: e instanceof PluginError ? e.code : "failed",
        message: errorText(e)
      });
    }
  }
  var queue = Promise.resolve();
  figma.ui.onmessage = (msg) => {
    switch (msg.type) {
      case "ui-ready":
        sendSelection();
        return;
      case "save-settings":
        figma.clientStorage.setAsync(SETTINGS_KEY, msg.settings).catch(() => void 0);
        return;
      case "notify":
        figma.notify(msg.message, { error: msg.error === true });
        return;
      default:
        queue = queue.then(() => handle(msg));
    }
  };
  figma.on("selectionchange", sendSelection);
  figma.on("currentpagechange", sendSelection);
})();
