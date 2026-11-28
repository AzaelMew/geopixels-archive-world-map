const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const zlib = require('node:zlib');

const bounds = (west, east, south = -1, north = 1) => ({
  getWest: () => west,
  getEast: () => east,
  getSouth: () => south,
  getNorth: () => north,
});
const tileCenterLng = x => ((x * 256 + 127.5) * 25) / 6378137 * 180 / Math.PI;
const key = ({x, y, world}) => `${x}/${y}@${world}`;
const deferred = () => {
  let resolve;
  const promise = new Promise(done => { resolve = done; });
  return {promise, resolve};
};
const response = (status = 200, bytes) => ({
  status,
  ok: status >= 200 && status < 300,
  blob: async () => ({status}),
  arrayBuffer: async () => bytes
    ? bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength)
    : new ArrayBuffer(0),
});
const fixtureBytes = name => Buffer.from(PNG_FIXTURES[name].base64, 'base64');
// Independent PNG reader for checking the viewer's encoder: zlib.crc32 is
// Node's own implementation, not the viewer's table.
function pngChunks(bytes) {
  const chunks = [];
  for (let at = 8; at + 12 <= bytes.length;) {
    const length = bytes.readUInt32BE(at);
    const type = bytes.toString('latin1', at + 4, at + 8);
    chunks.push({
      type,
      body: bytes.subarray(at + 8, at + 8 + length),
      crcOk: (zlib.crc32(bytes.subarray(at + 4, at + 8 + length)) >>> 0) === bytes.readUInt32BE(at + 8 + length),
    });
    at += 12 + length;
  }
  return chunks;
}
function pngHeader(bytes) {
  const ihdr = pngChunks(bytes).find(chunk => chunk.type === 'IHDR').body;
  return {width: ihdr.readUInt32BE(0), height: ihdr.readUInt32BE(4),
    depth: ihdr[8], colourType: ihdr[9], interlace: ihdr[12]};
}
const pngRaw = bytes => zlib.inflateSync(Buffer.concat(
  pngChunks(bytes).filter(chunk => chunk.type === 'IDAT').map(chunk => chunk.body)));

// Real PNGs from a throwaway Go program using image/png with BestSpeed —
// the same encoder storage.go storeTile uses. `opaque` is fully opaque so Go
// writes colour type 2 (RGB); `alpha` has transparent pixels so it writes
// colour type 6 (RGBA). `filters` is hand-built with one row per PNG filter
// (None, Sub, Up, Average, Paeth) because Go's adaptive encoder only picks
// Sub/Paeth here; `palette` is a hand-built colour type 3 PNG the decoder must
// reject (the server never writes one). `rgba` is
// the exact expected straight-alpha output.
const PNG_FIXTURES = {
  opaque: {
    width: 7, height: 5, colourType: 2, depth: 8,
    filters: [4, 4, 4, 1, 4],
    rgba: [
      0, 0, 0, 255, 7, 13, 29, 255, 14, 26, 58, 255, 21, 39, 87, 255, 28, 52, 116, 255,
      35, 65, 145, 255, 42, 78, 174, 255, 49, 91, 203, 255, 56, 104, 232, 255, 63, 117,
      5, 255, 70, 130, 34, 255, 77, 143, 63, 255, 84, 156, 92, 255, 91, 169, 121, 255,
      98, 182, 150, 255, 105, 195, 179, 255, 112, 208, 208, 255, 119, 221, 237, 255,
      126, 234, 10, 255, 133, 247, 39, 255, 140, 4, 68, 255, 147, 17, 97, 255, 154, 30,
      126, 255, 161, 43, 155, 255, 168, 56, 184, 255, 175, 69, 213, 255, 182, 82, 242,
      255, 189, 95, 15, 255, 196, 108, 44, 255, 203, 121, 73, 255, 210, 134, 102, 255,
      217, 147, 131, 255, 224, 160, 160, 255, 231, 173, 189, 255, 238, 186, 218, 255],
    base64:
    'iVBORw0KGgoAAAANSUhEUgAAAAcAAAAFCAIAAAAG+GGPAAAAS0lEQVR4AQTAMQ3EMBQEUZ9kaaopDsCCMB5XwRRY' +
    'n8jCyNtrLQwGg8Fg9rmDwWCxWOw+d7A4GAwW+3v/DwaDwWAw+9zBYrFYLM43AO4LFbqxSb0VAAAAAElFTkSuQmCC',
  },
  alpha: {
    width: 7, height: 5, colourType: 6, depth: 8,
    filters: [4, 4, 1, 1, 1],
    rgba: [
      0, 255, 0, 0, 11, 250, 3, 17, 22, 245, 6, 34, 33, 240, 9, 51, 44, 235, 12, 68, 55,
      230, 15, 85, 66, 225, 18, 102, 77, 220, 21, 119, 88, 215, 24, 136, 99, 210, 27,
      153, 110, 205, 30, 170, 121, 200, 33, 187, 132, 195, 36, 204, 143, 190, 39, 221,
      154, 185, 42, 238, 165, 180, 45, 255, 176, 175, 48, 16, 187, 170, 51, 33, 198,
      165, 54, 50, 209, 160, 57, 67, 220, 155, 60, 84, 231, 150, 63, 101, 242, 145, 66,
      118, 253, 140, 69, 135, 8, 135, 72, 152, 19, 130, 75, 169, 30, 125, 78, 186, 41,
      120, 81, 203, 52, 115, 84, 220, 63, 110, 87, 237, 74, 105, 90, 254, 85, 100, 93,
      15, 96, 95, 96, 32, 107, 90, 99, 49, 118, 85, 102, 66],
    base64:
    'iVBORw0KGgoAAAANSUhEUgAAAAcAAAAFCAYAAACJmvbYAAAAOElEQVR4AWJh+M/AwP2bWRAbZvG9K1qOS5Jx1k6t' +
    'd9h0cf9mFmR8Ps0+FZsEWNKkOOQOjINOAwYA8Q0qMGUAcWcAAAAASUVORK5CYII=',
  },
  filters: {
    width: 5, height: 5, colourType: 6, depth: 8,
    filters: [0, 1, 2, 3, 4],
    rgba: [
      0, 0, 0, 255, 40, 2, 30, 255, 80, 4, 60, 255, 120, 6, 90, 255, 160, 8, 120, 255,
      3, 50, 30, 255, 43, 52, 60, 255, 83, 54, 90, 255, 123, 56, 120, 255, 163, 58, 150,
      255, 6, 100, 60, 255, 46, 102, 90, 255, 86, 104, 120, 255, 126, 106, 150, 255,
      166, 108, 180, 255, 9, 150, 90, 255, 49, 152, 120, 255, 89, 154, 150, 255, 129,
      156, 180, 255, 169, 158, 210, 255, 12, 200, 120, 255, 52, 202, 150, 255, 92, 204,
      180, 255, 132, 206, 210, 255, 172, 208, 240, 255],
    base64:
    'iVBORw0KGgoAAAANSUhEUgAAAAUAAAAFCAYAAACNbyblAAAAdklEQVR4nABpAJb/AAAAAP8oAh7/UAQ8/3gGWv+g' +
    'CHj/AQMyHv8oAh4AKAIeACgCHgAoAh4AAgMyHgADMh4AAzIeAAMyHgADMh4AAwZkPIAWGh4AFhoeABYaHgAWGh4A' +
    'BAMyHgADAh4AAwIeAAMCHgADAh4AAwA+Ow8kM/IkkgAAAABJRU5ErkJggg==',
  },
  // Hand-built palette PNG (colour type 3) with tRNS: one palette entry is
  // fully transparent, one semi-transparent.
  palette: {
    width: 3, height: 2, colourType: 3, depth: 8,
    filters: [0, 1],
    rgba: [
      10, 20, 30, 255, 200, 100, 50, 128, 5, 250, 120, 0,
      5, 250, 120, 0, 200, 100, 50, 128, 10, 20, 30, 255],
    base64:
    'iVBORw0KGgoAAAANSUhEUgAAAAMAAAACCAMAAACqqpYoAAAACVBMVEUKFB7IZDIF+nikMPSwAAAAA3RSTlP/gAB/bWh4' +
    'AAAAFUlEQVR4nAAIAPf/AAABAgEC//8DAAMfAgViwOrIAAAAAElFTkSuQmCC',
  },
  // 256x256 z13 tiles (span = 256): a solid background with one marker pixel
  // whose exact RGBA the export tests assert. tile10 keeps alpha (colour
  // type 6) so straight alpha survives the composite.
  tile00: {
    width: 256, height: 256, colourType: 2, depth: 8,
    marker: {x: 255, y: 255, rgba: [200, 100, 50, 255]},
    base64:
    'iVBORw0KGgoAAAANSUhEUgAAAQAAAAEACAIAAADTED8xAAAEE0lEQVR4AezTQREAIAwDQYZBDCIQgX81/fRTDdnE' +
    'wu257y+z1G3lKz+y/D4AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
    'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
    'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
    'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
    'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAADAAFDs00EJ' +
    'AAAIwECwf2hL6GNwrMJOemhMZarrqUoBAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
    'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
    'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
    'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
    'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
    'AAAARAEs+3RQAgAAAzEM5l/0VNyjECqhRKHOqsoqLQIAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
    'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
    'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
    'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
    'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
    'AAAAAAAAAAAAAAAAYAzgNdLhAo1HgAEABvgEYQrJXoEAAAAASUVORK5CYII=',
  },
  tile10: {
    width: 256, height: 256, colourType: 6, depth: 8,
    marker: {x: 0, y: 255, rgba: [50, 100, 200, 128]},
    base64:
    'iVBORw0KGgoAAAANSUhEUgAAAQAAAAEACAYAAABccqhmAAAG00lEQVR4AezXMQ2AQBBE0WGDGEQgAv9mIJDQUNHP' +
    'yzVr4N/krce+nUmW5Hlut7voHsELXvA9wX97n3v2Lb/lt/xdy/9+BCN+8Yu/M34EQAAEQAAEQAAEQAAEQAAEQAAE' +
    'QAAEQAAEQAAEQAAEQAAEQAAEQAAEQAAEQAAEQAAEQAAEQAAEQAAEQAAEQAAEQAAEQAAEQAAEQAAEQAAEQAAEQAAE' +
    'QAAEQAAEQAAEQAAEQAAEQAAEQAAEQAAEQAAEQAAEQAAEQAAEQAAEQAAEQAAEQAAEQAAEQAAEQAAEQAAEQAAEQAAE' +
    'QAAEQAAEQAAEQAAEQAAEQAAEQAAEQAAEQAAEQAAEQAAEQAAEQAAEQAAEQAAEQAAEQAAEQAAEQAAEQAAEQAAEQAAE' +
    'QAAEQAAEQAAEQAAEQAAEQAAEQAAEQAAEQAAEQAAEQAAEQAAEQAAEQAAEQAAEQAAEQAAEQAAEQAAEQAAEQAAEQAAE' +
    'QAAEQAAEQAAEQAAEQAAEQAAEQAAEQAAEQAAEQAAEQAAEQAAEQAAEQAAEQAAEQAAEQAAEQAAEQAAEQAAEQAAEQAAE' +
    'QAAEQAAEQIAfBLjYr2MbAGEghqKf239nEGwQOsJTmhS+0pZe1Vkd9bzl/6weyMvL75OfezbeLIchMASG4PtDMMqv' +
    '/Mr/z/IjAAIgAAIgAAIgAAIgAAIgAAIgAAIgAAIgAAIgAAIgAAIgAAIgAAIgAAIgAAIgAAIgAAIgAAIgAAIgAAIg' +
    'AAIgAAIgAAIgAAIgAAIgAAIgAAIgAAIgAAIgAAIgAAIgAAIgAAIgAAIgAAIgAAIgAAIgAAIgAAIgAAIgAAIgAAIg' +
    'AAIgAAIgAAIgAAIgAAIgAAIgAAIgAAIgAAIgAAIgAAIgAAIgAAIgAAIgAAIgAAIgAAIgAAIgAAIgAAIgAAIgAAIg' +
    'AAIgAAIgAAIgAAIgAAIgAAIgAAIgAAIgAAIgAAIgAAIgAAIgAAIgAAIgAAIgAAIgAAIgAAIgAAIgAAIgAAIgAAIg' +
    'AAIgAAIgAAIgAAIgAAIgAAIgAAIgAAIgAAIgAAIgAAIgAAIgAAIgAAIgAAIgAAIgAAIgAAIgAAIgAAIgAAIgAAIg' +
    'AAIgAAIgAAIgAAIgAAIgAAIgAAIgAAIgAAIgAAIgAAIgAAIgwNYEuNivYxsAgRgGgCb77wxSEA0DJF9c9x1uHHNJ' +
    'kjvJ9T7n39WfXQ7RCWSQQYbxDLVxdRRe4RV+p/D/vtfm70fHsfyW3/KPL/93CBAAARAAARAAARAAARAAARAAARAA' +
    'ARAAARAAARAAARAAARAAARAAARAAARAAARAAARAAARAAARAAARAAARAAARAAARAAARAAARAAARAAARAAARAAARAA' +
    'ARAAARAAARAAARAAARAAARAAARAAARAAARAAARAAARAAARAAARAAARAAARAAARAAARAAARAAARAAARAAARAAARAA' +
    'ARAAARAAARAAARAAARAAARAAARAAARAAARAAARAAARAAARAAARAAARAAARAAARAAARAAARAAARAAARAAARAAARAA' +
    'ARAAARAAARAAARAAARAAARAAARAAARAAARAAARAAARAAARAAARAAARAAARAAARAAARAAARAAARAAARAAARAAARAA' +
    'ARAAARAAARAAARAAARAAARAAARAAARAAARAAARAAARAAARAAARAAARAAARAAARAAARAAARAAARAAARAAARAAARAA' +
    'ARAAARAAARAAARDgVAI87NexDYUwEANQ56b5Y/5RmI1FgkRGAIpTXiqXbmLdS5JkJhkr9svVsbTOOuv8TufqvF6G' +
    'wBAYgmdDUPc3cgW4AlwBW14BCIAACIAACIAACIAACIAACIAACIAACIAACIAACIAACIAACIAACIAACIAACIAACIAA' +
    'CIAACIAACIAACIAACIAACIAACIAACIAACIAACIAACIAACIAACIAACIAACIAACIAACIAACIAACIAACIAACIAACIAA' +
    'CIAACIAACIAACIAACIAACIAACIAACIAACIAACIAACIAACIAACIAACIAACIAACIAACIAACIAACIAACIAACIAACIAA' +
    'CIAACIAACIAACIAACIAACIAACIAACIAACIAACIAACIAACIAACIAACIAACIAACIAACIAACIAACIAACIAACIAACIAA' +
    'CIAACIAACIAACIAACIAACIAACIAACIAACIAACIAACIAACIAACIAACIAACIAACIAACIAACIAACIAACIAACIAACIAA' +
    'CIAACIAACIAACIAACIAACIAACIAACIAACIAACIAACIAACIAACIAACIAACIAAnxPg/B3/JCPrTVneJV8Cp/gRnuYB' +
    'AwCWSF7cY2+KiwAAAABJRU5ErkJggg==',
  },
  tile0m1: {
    width: 256, height: 256, colourType: 2, depth: 8,
    marker: {x: 255, y: 0, rgba: [240, 30, 60, 255]},
    base64:
    'iVBORw0KGgoAAAANSUhEUgAAAQAAAAEACAIAAADTED8xAAAEIElEQVR4AezTMQ2AQBBE0ckFCdRUqDolKEIVFUpI' +
    'CC0K5u1PVsG8ZT1mnKu867yH5Vt+3/K/9rkBAEAvgCTj/VJpAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
    'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
    'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
    'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
    'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
    'AAAAAAAAAADwA+Bhnw5KAABAAAaC/UNbQh+DYxV20kNjKlNdT1UKAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
    'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
    'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
    'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
    'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
    'AAAAAAAAAAAAAAAAAAAAAAAAIApg2aeDEgAAGIhhMP+ip+IehVAJJQp1VlVWaREAAAAAAAAAAAAAAAAAAAAAAAAA' +
    'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
    'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
    'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
    'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
    'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAGMArxEOQRAwAPMaBem06KhoAAAAAElFTkSuQmCC',
  },
};

function loadViewerFunctions(options = {}) {
  const html = fs.readFileSync('index.html', 'utf8');
  const match = html.match(/<script>\s*([\s\S]*?)<\/script>\s*<\/body>/);
  assert.ok(match, 'inline viewer script not found');

  let zoom = options.zoom ?? 1;
  let currentBounds = options.bounds ?? bounds(-0.01, 0.01);
  const fetchCalls = [];
  const fetchInits = [];
  const bitmapCloses = [];
  const bitmapCreates = [];
  let nextBitmapId = 1;
  const bitmapCloseCounts = new Map();
  const trackBitmap = async (...args) => {
    const id = nextBitmapId++;
    bitmapCreates.push({id, cropped: args.length > 2, options: args[1]});
    return {id, width: 256, height: 256,
      close() { bitmapCloseCounts.set(id, (bitmapCloseCounts.get(id) || 0) + 1); bitmapCloses.push(id); }};
  };
  const fetchResponses = options.fetchResponses ?? new Map();
  const controls = [];
  const createdElements = [];
  const elements = new Map();
  const makeClassList = () => {
    const names = new Set();
    return {
      add: (...list) => list.forEach(name => names.add(name)),
      remove: (...list) => list.forEach(name => names.delete(name)),
      contains: name => names.has(name),
      toggle: (name, force) => {
        const next = force === undefined ? !names.has(name) : !!force;
        next ? names.add(name) : names.delete(name);
        return next;
      },
      set: names,
    };
  };
  const elementFor = selector => {
    if (!elements.has(selector)) {
      elements.set(selector, {
        value: '', textContent: '', title: '', checked: false, hidden: false, disabled: false,
        style: {}, dataset: {}, attributes: {}, classList: makeClassList(),
        children: [], append(child) { this.children.push(child); },
        addEventListener() {},
        setAttribute(name, value) { this.attributes[name] = String(value); },
      });
    }
    return elements.get(selector);
  };
  const mapInstances = [];
  const interaction = () => ({
    enabled: true,
    enable() { this.enabled = true; },
    disable() { this.enabled = false; },
  });

  class MockMap {
    constructor(mapOptions = {}) {
      // Mimic MapLibre: LngLat throws on non-finite center/zoom, which would
      // kill the whole inline script before anything renders.
      const center = mapOptions.center || [];
      if (![mapOptions.zoom, ...center].every(Number.isFinite))
        throw new Error('Invalid LngLat object: non-finite center/zoom');
      this.options = mapOptions;
      this.events = new Map();
      this.layers = new Map();
      this.dragPan = interaction();
      this.boxZoom = interaction();
      this.doubleClickZoom = interaction();
      this.container = {
        classList: makeClassList(),
        listeners: new Map(),
        addEventListener(type, handler) { this.listeners.set(type, handler); },
        setPointerCapture() {},
        getBoundingClientRect: () => ({left: 0, top: 0, width: 800, height: 600}),
      };
      mapInstances.push(this);
    }
    getContainer() { return this.container; }
    unproject(point) { return {lng: point[0] / 100, lat: point[1] / 100}; }
    project(lngLat) { return {x: lngLat[0] * 100, y: lngLat[1] * 100}; }
    addControl(control) {
      controls.push(control);
      if (control.onAdd) control.onAdd(this);
    }
    addLayer(layer) { this.layers.set(layer.id, layer); }
    getLayer(id) { return this.layers.get(id); }
    // MapLibre drops every style layer on a style swap; style.load is what
    // brings the pixel layer back.
    setStyle(url, styleOptions) {
      this.styles = this.styles || [];
      this.styles.push({url, options: styleOptions});
      this.styleURL = url;
      this.styleOptions = styleOptions;
      this.layers.clear();
    }
    setProjection() {}
    getCenter() { return {lng: 0, lat: 0}; }
    on(name, handler) { this.events.set(name, handler); }
    getZoom() { return zoom; }
    getBounds() { return currentBounds; }
    triggerRepaint() {}
  }
  class MockPopup {
    setLngLat() { return this; }
    setHTML() { return this; }
    addTo() { return this; }
  }
  class MockPixelTileLayer {
    constructor(id) {
      this.id = id;
      this.tiles = new Map();
      this.map = {triggerRepaint() {}};
    }
    setTile(tileKey, bitmap) { this.tiles.set(tileKey, {hidden: false, bitmapId: bitmap?.id}); }
    hasTile(tileKey) { return this.tiles.has(tileKey); }
    removeTile(tileKey) { this.tiles.delete(tileKey); }
    clear() { this.tiles.clear(); }
  }

  const sandbox = {
    AbortController,
    Blob,
    CompressionStream,
    DecompressionStream,
    URLSearchParams,
    clearTimeout() {},
    console: {...console, error() {}},
    setTimeout: options.setTimeoutOverride
      ? (callback, delay) => {
          // Record long timers (retry backoff) for manual firing; short ones
          // (fallback delay) still run via microtask like the default mock.
          if (delay >= 1000) return options.setTimeoutOverride(callback, delay);
          queueMicrotask(callback); return 1;
        }
      : (callback => { queueMicrotask(callback); return 1; }),
    createImageBitmap: options.createImageBitmap || trackBitmap,
    navigator: options.navigator ?? {},
    document: {
      documentElement: {dataset: {}},
      querySelector: selector => elementFor(selector),
      addEventListener() {},
      createElement: tag => {
        const name = String(tag || '').toUpperCase();
        // Export must never touch a canvas: Brave's farbling perturbs readback.
        if (name === 'CANVAS' && options.forbidCanvas)
          throw new Error('canvas must not be created for export');
        const element = {tagName: name, remove() {}, style: {}, hidden: false, dataset: {}, classList: makeClassList()};
        if (name === 'CANVAS') {
          element.width = 0; element.height = 0; element.draws = [];
          element.getContext = () => ({canvas: element, imageSmoothingEnabled: true,
            drawImage(...args) { element.draws.push(args); }, clearRect() {}, fillRect() {},
            getImageData() { throw new Error('getImageData must not be used for export'); }});
          element.toBlob = () => { throw new Error('toBlob must not be used for export'); };
        }
        if (name === 'A') {
          element.href = ''; element.download = '';
          element.click = () => { element.clicked = true; };
        }
        createdElements.push(element);
        return element;
      },
    },
    fetch: async (url, init) => {
      fetchCalls.push(url);
      fetchInits.push({url, init});
      let value = fetchResponses.get(url);
      if (typeof value === 'function') value = value({url, init}); // dynamic stub support
      if (value instanceof Error) throw value;
      if (value?.then) return value;
      return value ?? response();
    },
    history: {replaceState() {}},
    location: {pathname: '/', search: options.search ?? ''},
    maplibregl: {Map: MockMap, NavigationControl: class {}, Popup: MockPopup},
    PixelTileLayer: MockPixelTileLayer,
    localStorage: options.localStorage,
    URL: {createObjectURL: blob => `blob:test/${blob?.size ?? 0}`, revokeObjectURL() {}},
  };
  const context = {
    ...sandbox,
    zoomForTest: value => { zoom = value; },
    boundsForTest: value => { currentBounds = value; },
  };
  vm.runInNewContext(`${match[1]}
    globalThis.__viewerTest={
      prioritizeNativeTiles,
      nativeZoomThreshold,
      movingDataLevel,
      settledDataLevel,
      scheduleTileRefresh,
      performRefresh,
      prefetchNextLevel,
      setDetail(value){detailBias=value},
      getDetail(){return detailBias},
      mapStyleURL,
      lowPowerInput,
      tileBudget,
      detailInput,
      appVersion: typeof appVersion==='undefined'?null:appVersion,
      creditText: credit.textContent,
      setZoom(value){zoomForTest(value)},
      setBounds(value){boundsForTest(value)},
      setTargets(tiles){visibleNativeTiles=()=>tiles},
      setLayer(layer){pixelTileLayer=layer},
      setState(version,level){archiveVersion=version;displayedLevel=level},
      getState(){return {displayedLevel,lastViewportSignature,refreshGeneration,archiveVersion}},
      cellFromLngLat,
      selectionBounds,
      allowedScales,
      defaultExportScale,
      startSelection,
      cancelSelection,
      endSelection,
      openExportPanel,
      exportArea,
      runExport,
      triggerDownload,
      decodePNG,
      encodePNG,
      coordinatesText,
      copyCoordinates,
      exportCoords,
      exportCopy,
      scaleButtons,
      selectionElement,
      exportPanel,
      selectionState(){return {selecting,selection:selection?{...selection}:null,scale:exportScale}},
    };
  `, context);
  return {
    ...context.__viewerTest,
    fetchCalls,
    fetchInits,
    fetchResponses,
    bitmapCloses,
    bitmapCreates,
    bitmapCloseCounts,
    MockPixelTileLayer,
    document: context.document,
    createdElements,
    elements,
    mapInstances,
  };
}

async function spinUntil(predicate, message) {
  for (let attempt = 0; attempt < 50; attempt++) {
    if (predicate()) return;
    await new Promise(resolve => setImmediate(resolve));
  }
  assert.fail(message);
}

test('visible native tiles are ordered center-first without changing the target set', () => {
  const {prioritizeNativeTiles} = loadViewerFunctions();
  const tiles = [
    {x: 4, y: 0, world: 0},
    {x: 0, y: 0, world: 0},
    {x: -4, y: 0, world: 0},
    {x: 0, y: 3, world: 0},
  ];
  const ordered = prioritizeNativeTiles(tiles, 13, bounds(-0.01, 0.01));
  assert.equal(key(ordered[0]), '0/0@0');
  assert.deepEqual([...ordered].map(key).sort(), [...tiles].map(key).sort());
  assert.equal(key(tiles[0]), '4/0@0', 'priority sorting mutated the generated target list');
});

test('priority uses signed coordinates and the displayed world copy', () => {
  const {prioritizeNativeTiles} = loadViewerFunctions();
  const signed = [{x: 1, y: 0, world: 0}, {x: -2, y: 0, world: 0}];
  const signedCenter = tileCenterLng(-2);
  assert.equal(prioritizeNativeTiles(signed, 13, bounds(signedCenter - 0.01, signedCenter + 0.01))[0].x, -2);

  const copies = [{x: 0, y: 0, world: 0}, {x: 0, y: 0, world: 1}];
  assert.equal(prioritizeNativeTiles(copies, 13, bounds(359.99, 360.01))[0].world, 1);

  const antimeridian = [{x: 0, y: 0, world: 0}, {x: 3130, y: 0, world: 0}];
  assert.equal(prioritizeNativeTiles(antimeridian, 13, bounds(179, -179))[0].x, 3130);
});

test('native z13 transition remains at actual MapLibre zoom 10.5', () => {
  const viewer = loadViewerFunctions({zoom: 10.4999});
  assert.equal(viewer.nativeZoomThreshold, 10.5);
  assert.equal(viewer.movingDataLevel(), 10);
  viewer.setZoom(10.5);
  assert.equal(viewer.movingDataLevel(), 13);
  assert.equal(viewer.settledDataLevel(), 13);
});

test('rendered credit uses the centrally defined application version', () => {
  const {appVersion, creditText} = loadViewerFunctions();
  assert.equal(appVersion, '0.3.0');
  assert.equal(creditText, `By Azael - V${appVersion}`);
});

test('non-numeric lng/lat/zoom fall back to the default view instead of throwing', () => {
  // MapLibre's LngLat throws on NaN, which used to kill the whole script and
  // leave a blank page for ?lat=abc links.
  const bad = loadViewerFunctions({search: '?lng=abc&lat=def&zoom=NaN'});
  assert.deepEqual([...bad.mapInstances[0].options.center], [0, 0]);
  assert.equal(bad.mapInstances[0].options.zoom, 1);
  assert.equal(bad.mapInstances[0].options.container, 'map');

  const blank = loadViewerFunctions({search: '?lng=&lat=&zoom='});
  assert.deepEqual([...blank.mapInstances[0].options.center], [0, 0]);
  assert.equal(blank.mapInstances[0].options.zoom, 1);

  const good = loadViewerFunctions({search: '?lng=-20.5&lat=10.25&zoom=5.5'});
  assert.deepEqual([...good.mapInstances[0].options.center], [-20.5, 10.25]);
  assert.equal(good.mapInstances[0].options.zoom, 5.5);

  // MapLibre also throws for |lat|>90, so an out-of-range share link has to clamp.
  for (const search of ['?lat=95', '?lat=-200']) {
    const outOfRange = loadViewerFunctions({search});
    const lat = outOfRange.mapInstances[0].options.center[1];
    assert.ok(lat >= -85 && lat <= 85, `${search} produced out-of-range latitude ${lat}`);
  }
});

test('unknown ?version falls back to the latest loaded version and starts its tiles', async () => {
  const versions = [
    {id: '2026-01-01', label: '2026-01-01', eventCount: 10},
    {id: '2026-02-01', label: '2026-02-01', eventCount: 20},
  ];
  const fetchResponses = new Map([
    ['/api/versions', {status: 200, ok: true, json: async () => versions}],
  ]);

  // ?version=999 matches no option: the old code set select.value='' so
  // archiveVersion became '' and every tile refresh bailed out forever.
  const viewer = loadViewerFunctions({search: '?version=999', fetchResponses});
  await viewer.mapInstances[0].events.get('load')();
  assert.equal(viewer.elements.get('#version').value, '2026-02-01');
  assert.equal(viewer.getState().archiveVersion, '2026-02-01',
    'archiveVersion stayed empty after an unknown ?version');
  await spinUntil(() => viewer.fetchCalls.some(url => url.startsWith('/tiles/2026-02-01/')),
    'fallback version never requested any tiles');

  // A known id is still honoured.
  const matched = loadViewerFunctions({search: '?version=2026-01-01', fetchResponses});
  await matched.mapInstances[0].events.get('load')();
  assert.equal(matched.elements.get('#version').value, '2026-01-01');
  assert.equal(matched.getState().archiveVersion, '2026-01-01');
  await spinUntil(() => matched.fetchCalls.some(url => url.startsWith('/tiles/2026-01-01/')),
    'requested version never requested any tiles');
});

test('native z13 starts first and exposes z12 transitional coverage while it loads', async () => {
  const native = deferred();
  const fetchResponses = new Map([
    ['/tiles/v/13/0/0.png?optional=1', native.promise],
    ['/tiles/v/12/0/0.png?optional=1', response()],
  ]);
  const viewer = loadViewerFunctions({zoom: 10.5, fetchResponses});
  const layer = new viewer.MockPixelTileLayer();
  viewer.setLayer(layer);
  viewer.setState('v', 12);
  viewer.setTargets([{x: 0, y: 0, world: 0}]);

  const refresh = viewer.performRefresh('v', 13, 'native', true);
  await spinUntil(() => layer.hasTile('fallback/v/13/0/0@0'), 'z12 transition never became visible');

  assert.deepEqual(viewer.fetchCalls.slice(0, 2), [
    '/tiles/v/13/0/0.png?optional=1',
    '/tiles/v/12/0/0.png?optional=1',
  ]);
  assert.equal(layer.tiles.get('fallback/v/13/0/0@0').hidden, false);

  native.resolve(response());
  assert.equal(await refresh, true);
  assert.equal(layer.hasTile('fallback/v/13/0/0@0'), false);
  assert.equal(layer.tiles.get('v/13/0/0@0').hidden, false);
});

test('moving across 10.5 immediately schedules z13 with z12 transition coverage', async () => {
  const native = deferred();
  const fetchResponses = new Map([
    ['/tiles/v/13/0/0.png?optional=1', native.promise],
    ['/tiles/v/12/0/0.png?optional=1', response()],
  ]);
  const viewer = loadViewerFunctions({zoom: 10.5, fetchResponses});
  const layer = new viewer.MockPixelTileLayer();
  viewer.setLayer(layer);
  viewer.setState('v', 12);
  viewer.setTargets([{x: 0, y: 0, world: 0}]);

  viewer.scheduleTileRefresh(false);
  await spinUntil(() => layer.hasTile('fallback/v/13/0/0@0'), 'moving refresh did not load z12 transition coverage');
  assert.equal(viewer.fetchCalls[0], '/tiles/v/13/0/0.png?optional=1');
  native.resolve(response());
});

test('native children replace each coarse parent atomically and independently', async () => {
  const centerSibling = deferred();
  const edge = deferred();
  const fetchResponses = new Map([
    ['/tiles/v/13/0/0.png?optional=1', response()],
    ['/tiles/v/13/1/0.png?optional=1', centerSibling.promise],
    ['/tiles/v/13/4/0.png?optional=1', edge.promise],
  ]);
  const viewer = loadViewerFunctions({zoom: 10.5, fetchResponses});
  const layer = new viewer.MockPixelTileLayer();
  layer.tiles.set('v/12/0/0@0', {hidden: false});
  layer.tiles.set('v/12/2/0@0', {hidden: false});
  viewer.setLayer(layer);
  viewer.setState('v', 12);
  viewer.setTargets([{x: 4, y: 0, world: 0}, {x: 1, y: 0, world: 0}, {x: 0, y: 0, world: 0}]);

  const refresh = viewer.performRefresh('v', 13, 'native', false);
  await spinUntil(() => layer.hasTile('v/13/0/0@0'), 'first center child never loaded');
  assert.equal(layer.tiles.get('v/13/0/0@0').hidden, true, 'partial native coverage leaked over its coarse parent');
  assert.equal(layer.tiles.get('v/12/0/0@0').hidden, false);

  centerSibling.resolve(response());
  await spinUntil(() => layer.tiles.get('v/13/1/0@0')?.hidden === false, 'complete center parent never transitioned');
  assert.equal(layer.tiles.get('v/13/0/0@0').hidden, false);
  assert.equal(layer.tiles.get('v/12/0/0@0').hidden, true, 'replaced center parent still bleeds through native transparency');
  assert.equal(layer.tiles.get('v/12/2/0@0').hidden, false, 'unfinished edge lost coarse coverage');

  edge.resolve(response());
  assert.equal(await refresh, true);
  assert.equal(layer.tiles.get('v/12/2/0@0').hidden, true);
});

test('moving before the transition finishes keeps revealed native regions native', async () => {
  const edge = deferred();
  const fetchResponses = new Map([
    ['/tiles/v/13/0/0.png?optional=1', response()],
    ['/tiles/v/13/1/0.png?optional=1', response()],
    ['/tiles/v/13/4/0.png?optional=1', edge.promise],
  ]);
  const viewer = loadViewerFunctions({zoom: 10.5, fetchResponses});
  const layer = new viewer.MockPixelTileLayer();
  layer.tiles.set('v/12/0/0@0', {hidden: false});
  layer.tiles.set('v/12/2/0@0', {hidden: false});
  viewer.setLayer(layer);
  viewer.setState('v', 12);
  viewer.setTargets([{x: 4, y: 0, world: 0}, {x: 1, y: 0, world: 0}, {x: 0, y: 0, world: 0}]);

  const first = viewer.performRefresh('v', 13, 'sig1', false);
  await spinUntil(() => layer.tiles.get('v/12/0/0@0')?.hidden === true, 'center parent never retired');

  // User moves: a new refresh supersedes the unfinished one.
  const second = viewer.performRefresh('v', 13, 'sig2', false);
  assert.equal(layer.tiles.get('v/12/0/0@0').hidden, true, 'move reset a completed region back to fallback');
  assert.equal(layer.tiles.get('v/13/0/0@0').hidden, false);
  assert.equal(layer.tiles.get('v/13/1/0@0').hidden, false);

  edge.resolve(response());
  assert.equal(await second, true);
  assert.equal(await first, false);
  assert.equal(layer.tiles.get('v/12/0/0@0').hidden, true);
});

test('failed edge coverage leaves coarse coverage without hiding completed center native tiles', async () => {
  const fetchResponses = new Map([
    ['/tiles/v/13/0/0.png?optional=1', response()],
    ['/tiles/v/13/4/0.png?optional=1', new Error('edge failed')],
  ]);
  const viewer = loadViewerFunctions({zoom: 10.5, fetchResponses});
  const layer = new viewer.MockPixelTileLayer();
  layer.tiles.set('v/12/0/0@0', {hidden: false});
  layer.tiles.set('v/12/2/0@0', {hidden: false});
  viewer.setLayer(layer);
  viewer.setState('v', 12);
  viewer.setTargets([{x: 4, y: 0, world: 0}, {x: 0, y: 0, world: 0}]);

  assert.equal(await viewer.performRefresh('v', 13, 'native', false), false);
  assert.equal(layer.tiles.get('v/13/0/0@0').hidden, false);
  assert.equal(layer.tiles.get('v/12/0/0@0').hidden, true);
  assert.equal(layer.tiles.get('v/12/2/0@0').hidden, false);
});

test('fast zoom out and back in during transition completes the native refresh', async () => {
  // settled z13 region backed only by a retained fallback (native 204), then a
  // coarse settle, then straight back in: the z13 settled refresh runs with
  // allowFallback=false and must count the retained fallback complete instead
  // of restaging forever.
  const fetchResponses = new Map([
    ['/tiles/v/13/0/0.png?optional=1', response(204)],
    ['/tiles/v/12/0/0.png?optional=1', response()],
    ['/tiles/v/10/0/0.png?optional=1', response()],
  ]);
  const viewer = loadViewerFunctions({zoom: 10.6, fetchResponses});
  const layer = new viewer.MockPixelTileLayer();
  viewer.setLayer(layer);
  viewer.setState('v', 13);
  viewer.setTargets([{x: 0, y: 0, world: 0}]);

  assert.equal(await viewer.performRefresh('v', 13, 'sig', true), true,
    'initial native settle should complete via retained fallback');
  assert.equal(layer.tiles.get('fallback/v/13/0/0@0')?.hidden, false,
    'z12 fallback coverage visible for the intentional-missing native');
  await viewer.performRefresh('v', 10, 'sig-coarse', true);
  viewer.setTargets([{x: 0, y: 0, world: 0}]);
  const result = await viewer.performRefresh('v', 13, 'sig-back', false);
  assert.equal(result, true, 'returning to native after fast zoom out/in should complete');
});

test('completing a refresh keeps settled fallback coverage visible alongside natives', async () => {
  // an intentional-missing target whose retained z12 fallback is already on
  // screen, next to a native-loaded sibling; completing the refresh must keep
  // the settled fallback visible instead of restaging the region.
  const fetchResponses = new Map([
    ['/tiles/v/13/0/0.png?optional=1', response()],
    ['/tiles/v/13/1/0.png?optional=1', response(204)],
    ['/tiles/v/12/0/0.png?optional=1', response()],
    ['/tiles/v/11/0/0.png?optional=1', response()],
  ]);
  const viewer = loadViewerFunctions({zoom: 10.6, fetchResponses});
  const layer = new viewer.MockPixelTileLayer();
  layer.tiles.set('fallback/v/13/1/0@0', {hidden: false});
  viewer.setLayer(layer);
  viewer.setState('v', 13);
  viewer.setTargets([{x: 0, y: 0, world: 0}, {x: 1, y: 0, world: 0}]);

  assert.equal(await viewer.performRefresh('v', 13, 'sig', true), true);
  const fb = layer.tiles.get('fallback/v/13/1/0@0');
  assert.ok(fb, 'completion sweep removed the retained fallback of a live cell');
  assert.equal(fb.hidden, false, 'completion sweep re-hid the settled fallback');
  assert.equal(layer.tiles.get('v/13/0/0@0')?.hidden, false, 'sweep hid a loaded native');
});

test('real threshold crossing from displayed z11 starts z13 immediately with concurrent z12 coverage', async () => {
  // The real policy path: 10.49 settles at z11 (movingDataLevel 10 -> settled 11),
  // crossing to exactly 10.5 must start native z13 right away while z12
  // transitional parents load concurrently, and a completed center child is not
  // gated by a slow edge target.
  const centerDetail = deferred(), edgeDetail = deferred(), slowParent = deferred();
  const fetchResponses = new Map([
    ['/tiles/v/13/0/0.png?optional=1', centerDetail.promise.then(response)],
    ['/tiles/v/13/4/0.png?optional=1', edgeDetail.promise.then(response)],
    ['/tiles/v/12/0/0.png?optional=1', slowParent.promise.then(response)],
    ['/tiles/v/12/2/0.png?optional=1', response()],
  ]);
  const viewer = loadViewerFunctions({zoom: 10.5, fetchResponses});
  const layer = new viewer.MockPixelTileLayer();
  viewer.setLayer(layer);
  viewer.setState('v', 11);
  viewer.setTargets([{x: 4, y: 0, world: 0}, {x: 0, y: 0, world: 0}]);

  const refresh = viewer.performRefresh('v', 13, 'crossing', true);
  // z13 fetches fire immediately; z12 parents are requested concurrently (not
  // sequenced after some parent gate): all four URLs land in the same pool pass.
  await spinUntil(() =>
    viewer.fetchCalls.includes('/tiles/v/13/0/0.png?optional=1') &&
    viewer.fetchCalls.includes('/tiles/v/13/4/0.png?optional=1') &&
    viewer.fetchCalls.includes('/tiles/v/12/0/0.png?optional=1'),
    'z13 or z12 transitional fetches never fired');
  // Real ordering assertion: the center z13 detail request must be issued
  // before the far-edge z12 transitional parent (center-first, z13 not gated).
  assert.ok(viewer.fetchCalls.indexOf('/tiles/v/13/0/0.png?optional=1') <
    viewer.fetchCalls.lastIndexOf('/tiles/v/12/2/0.png?optional=1'),
    'z13 center request must precede edge z12 transitional fetch');
  slowParent.resolve(); await spinUntil(() => true, '');
  await new Promise(r => setImmediate(r));
  assert.equal(layer.tiles.get('fallback/v/13/4/0@0')?.hidden ?? undefined, false,
    'ready z12 transitional coverage (cropped parent) stays revealed while children load');
  centerDetail.resolve();
  await spinUntil(() => layer.hasTile('v/13/0/0@0'), 'center native never became visible');
  assert.equal(layer.tiles.get('v/13/0/0@0').hidden, false,
    'center child revealed before slow edge finished');
  edgeDetail.resolve();
  assert.equal(await refresh, true);
});

test('z12 regions in the same z11 parent reveal independently after atomic replacement coverage', async () => {
  // z11 -> z13: x=0 and x=2 share z11 parent 0, but belong to separate
  // z12 parents (0 and 1). This fails if transition groups remain at z11.
  const fastDetail = deferred(), slowDetail = deferred();
  const fastParent12 = deferred(), slowParent12 = deferred();
  const fetchResponses = new Map([
    ['/tiles/v/13/0/0.png?optional=1', fastDetail.promise.then(response)],
    ['/tiles/v/13/2/0.png?optional=1', slowDetail.promise.then(response)],
    ['/tiles/v/12/0/0.png?optional=1', fastParent12.promise.then(response)],
    ['/tiles/v/12/1/0.png?optional=1', slowParent12.promise.then(response)],
  ]);
  const viewer = loadViewerFunctions({zoom: 10.5, fetchResponses});
  const layer = new viewer.MockPixelTileLayer();
  layer.tiles.set('v/11/0/0@0', {hidden: false});
  viewer.setLayer(layer);
  viewer.setState('v', 11);
  viewer.setTargets([{x: 2, y: 0, world: 0}, {x: 0, y: 0, world: 0}]);

  const refresh = viewer.performRefresh('v', 13, 'crossing-same-parent', true);
  await spinUntil(() =>
    viewer.fetchCalls.includes('/tiles/v/13/0/0.png?optional=1') &&
    viewer.fetchCalls.includes('/tiles/v/13/2/0.png?optional=1') &&
    viewer.fetchCalls.includes('/tiles/v/12/0/0.png?optional=1') &&
    viewer.fetchCalls.includes('/tiles/v/12/1/0.png?optional=1'),
    'z13/z12 fetches for both z12 regions never fired');

  fastParent12.resolve();
  fastDetail.resolve();
  await spinUntil(() => layer.hasTile('v/13/0/0@0'),
    'ready native child inside a finished z12 region was withheld');
  assert.equal(layer.tiles.get('v/11/0/0@0').hidden, false,
    'z11 parent was retired before the other z12 region had replacement coverage');
  assert.equal(layer.tiles.get('v/13/0/0@0').hidden, true,
    'native child revealed over an uncovered z11 sibling region');
  assert.equal(layer.hasTile('v/13/2/0@0'), false,
    'slow sibling unexpectedly completed before its promises resolved');

  slowParent12.resolve();
  await spinUntil(() => layer.tiles.get('fallback/v/13/2/0@0')?.hidden === false,
    'slow z12 region did not retain transitional coverage');
  assert.equal(layer.tiles.get('v/11/0/0@0').hidden, true,
    'z11 parent remained visible under complete z12/native replacement coverage');
  assert.equal(layer.tiles.get('v/13/0/0@0').hidden, false,
    'ready native region did not reveal after sibling fallback coverage arrived');
  slowDetail.resolve();
  await spinUntil(() => layer.hasTile('v/13/2/0@0'), 'slow native child never revealed');
  assert.equal(await refresh, true);
});

test('settling at a lower level does not hide or evict retained z13 coverage', async () => {
  const fetchResponses = new Map([
    ['/tiles/v/10/0/0.png?optional=1', response()],
  ]);
  const viewer = loadViewerFunctions({zoom: 10.4, fetchResponses});
  const layer = new viewer.MockPixelTileLayer();
  // State left behind by a completed native session: revealed z13 children plus
  // their retired coarse parents and a retained fallback for an empty tile.
  layer.tiles.set('v/13/1/1@0', {hidden: false});
  layer.tiles.set('v/13/-1/-1@0', {hidden: false});
  layer.tiles.set('v/12/0/0@0', {hidden: true});
  layer.tiles.set('fallback/v/13/2/2@0', {hidden: false});
  viewer.setLayer(layer);
  viewer.setState('v', 13);
  viewer.setTargets([{x: 0, y: 0, world: 0}]);

  await viewer.performRefresh('v', 10, 'coarse', true);
  // Spec: below 10.5 cached z13 stays cached but is hidden (no GPU cost under
  // coarse coverage); zooming back to 10.5+ reuses it.
  assert.equal(layer.tiles.get('v/13/1/1@0')?.hidden, true, 'stale native coverage kept rendered below threshold');
  assert.ok(layer.tiles.has('v/13/1/1@0'), 'coarse settle evicted cached native coverage');
  assert.equal(layer.tiles.get('v/13/-1/-1@0')?.hidden, true, 'sibling world copy kept rendered below threshold');
  assert.ok(layer.tiles.has('fallback/v/13/2/2@0'), 'coarse settle evicted retained empty-tile fallback');
});

test('aborted edge coverage does not hide completed center native tiles', async () => {
  const fetchResponses = new Map([
    ['/tiles/v/13/0/0.png?optional=1', response()],
    ['/tiles/v/13/4/0.png?optional=1', new DOMException('aborted', 'AbortError')],
  ]);
  const viewer = loadViewerFunctions({zoom: 10.5, fetchResponses});
  const layer = new viewer.MockPixelTileLayer();
  layer.tiles.set('v/12/0/0@0', {hidden: false});
  layer.tiles.set('v/12/2/0@0', {hidden: false});
  viewer.setLayer(layer);
  viewer.setState('v', 12);
  viewer.setTargets([{x: 4, y: 0, world: 0}, {x: 0, y: 0, world: 0}]);

  assert.equal(await viewer.performRefresh('v', 13, 'native', false), false);
  assert.equal(layer.tiles.get('v/13/0/0@0').hidden, false);
  assert.equal(layer.tiles.get('v/12/0/0@0').hidden, true);
  assert.equal(layer.tiles.get('v/12/2/0@0').hidden, false);
});

test('transient native failure shows z12 coverage but keeps the refresh incomplete for retry', async () => {
  const flaky = deferred();
  const fetchResponses = new Map([
    ['/tiles/v/13/0/0.png?optional=1', flaky.promise.then(() => { throw new Error('flaky'); })],
    ['/tiles/v/12/0/0.png?optional=1', response()],
  ]);
  const viewer = loadViewerFunctions({zoom: 10.5, fetchResponses});
  const layer = new viewer.MockPixelTileLayer();
  viewer.setLayer(layer);
  viewer.setState('v', 12);
  viewer.setTargets([{x: 0, y: 0, world: 0}]);

  const first = viewer.performRefresh('v', 13, 'sigA', true);
  await spinUntil(() => layer.hasTile('fallback/v/13/0/0@0'), 'fallback coverage never appeared after native failure');
  flaky.resolve();
  assert.equal(await first, false, 'failed native tile must not report the viewport complete');
  const state = viewer.getState();
  assert.notEqual(state.lastViewportSignature, 'sigA', 'completed signature would suppress every retry');
  assert.equal(state.displayedLevel, 12);

  fetchResponses.set('/tiles/v/13/0/0.png?optional=1', response());
  assert.equal(await viewer.performRefresh('v', 13, 'sigB', true), true);
  assert.equal(layer.hasTile('fallback/v/13/0/0@0'), false);
  assert.equal(layer.tiles.get('v/13/0/0@0').hidden, false);
  const settled = viewer.getState();
  assert.equal(settled.displayedLevel, 13);
  assert.equal(settled.lastViewportSignature, 'sigB');
});

test('intentional missing native tile with available parent coverage completes its transition', async () => {
  const fetchResponses = new Map([
    ['/tiles/v/13/-1/0.png?optional=1', response(204)],
    ['/tiles/v/12/-1/0.png?optional=1', response()],
  ]);
  const viewer = loadViewerFunctions({zoom: 10.5, fetchResponses});
  const layer = new viewer.MockPixelTileLayer();
  viewer.setLayer(layer);
  viewer.setState('v', 12);
  viewer.setTargets([{x: -1, y: 0, world: 1}]);

  assert.equal(await viewer.performRefresh('v', 13, 'native', true), true,
    'a fully-covered region must complete even when every native tile is intentionally missing');
  const settled = viewer.getState();
  assert.equal(settled.displayedLevel, 13);
  assert.equal(settled.lastViewportSignature, 'native');
});

test('intentional missing native tile retains its z12 transitional coverage', async () => {
  const fetchResponses = new Map([
    ['/tiles/v/13/-1/0.png?optional=1', response(204)],
    ['/tiles/v/12/-1/0.png?optional=1', response()],
  ]);
  const viewer = loadViewerFunctions({zoom: 10.5, fetchResponses});
  const layer = new viewer.MockPixelTileLayer();
  viewer.setLayer(layer);
  viewer.setState('v', 12);
  viewer.setTargets([{x: -1, y: 0, world: 1}]);

  assert.equal(await viewer.performRefresh('v', 13, 'native', true), true);
  assert.equal(layer.hasTile('fallback/v/13/-1/0@1'), true);
  assert.equal(layer.tiles.get('fallback/v/13/-1/0@1').hidden, false);
});

test('intentional missing lower-level tile keeps existing empty-tile behavior', async () => {
  const fetchResponses = new Map([
    ['/tiles/v/12/0/0.png?optional=1', response(204)],
    ['/tiles/v/11/0/0.png?optional=1', response()],
  ]);
  const viewer = loadViewerFunctions({zoom: 10.4, fetchResponses});
  const layer = new viewer.MockPixelTileLayer();
  viewer.setLayer(layer);
  viewer.setState('v', 11);
  viewer.setTargets([{x: 0, y: 0, world: 0}]);

  assert.equal(await viewer.performRefresh('v', 12, 'coarse', true), true);
  assert.equal(layer.hasTile('fallback/v/12/0/0@0'), false);
});

test('native refresh requests exactly the visible z13 targets without viewport padding', async () => {
  const viewer = loadViewerFunctions({zoom: 10.5});
  const layer = new viewer.MockPixelTileLayer();
  viewer.setLayer(layer);
  viewer.setState('v', 12);
  viewer.setTargets([{x: -1, y: 2, world: 0}, {x: 3, y: 4, world: 1}]);

  assert.equal(await viewer.performRefresh('v', 13, 'native', false), true);
  assert.deepEqual(viewer.fetchCalls.filter(url => url.includes('/13/')).sort(), [
    '/tiles/v/13/-1/2.png?optional=1',
    '/tiles/v/13/3/4.png?optional=1',
  ]);
});

test('detail win closes the delayed discarded fallback bitmap exactly once', async () => {
  const detail = deferred(), parent = deferred();
  const fetchResponses = new Map([
    ['/tiles/v/13/0/0.png?optional=1', detail.promise.then(response)],
    ['/tiles/v/12/0/0.png?optional=1', parent.promise.then(response)],
  ]);
  const viewer = loadViewerFunctions({zoom: 10.5, fetchResponses});
  const layer = new viewer.MockPixelTileLayer();
  viewer.setLayer(layer);
  viewer.setState('v', 12);
  viewer.setTargets([{x: 0, y: 0, world: 0}]);

  const refresh = viewer.performRefresh('v', 13, 'sig', true);
  await spinUntil(() =>
    viewer.fetchCalls.includes('/tiles/v/13/0/0.png?optional=1') &&
    viewer.fetchCalls.includes('/tiles/v/12/0/0.png?optional=1'),
    'detail and delayed fallback did not both start');
  detail.resolve();
  assert.equal(await refresh, true);
  parent.resolve();
  await spinUntil(() => viewer.bitmapCreates.some(bitmap => bitmap.cropped),
    'delayed fresh fallback crop never materialized');
  // Uploaded detail ownership transfers to the layer, then the source bitmap
  // closes exactly once after upload.
  const detailId = layer.tiles.get('v/13/0/0@0')?.bitmapId;
  assert.ok(detailId, 'native detail bitmap was never uploaded');
  assert.equal(viewer.bitmapCloseCounts.get(detailId), 1,
    `uploaded detail bitmap #${detailId} did not close exactly once`);

  // Cropped fallback bitmaps use createImageBitmap's crop overload. Detail won,
  // so every delayed crop is discarded and must still close exactly once.
  const fallbackCrops = viewer.bitmapCreates.filter(bitmap => bitmap.cropped);
  assert.ok(fallbackCrops.length >= 1, 'delayed fresh fallback crop never materialized');
  for (const {id} of fallbackCrops) {
    assert.equal(viewer.bitmapCloseCounts.get(id), 1,
      `discarded fallback bitmap #${id} did not close exactly once`);
  }
  for (const [id, count] of viewer.bitmapCloseCounts) {
    assert.equal(count, 1, `bitmap #${id} closed ${count} times`);
  }
});

test('stale-generation fallback result has its bitmap closed', async () => {
  const gate = deferred();
  const fetchResponses = new Map([
    ['/tiles/v/13/0/0.png?optional=1', gate.promise.then(response)],
    ['/tiles/v/12/0/0.png?optional=1', response()],
  ]);
  const viewer = loadViewerFunctions({zoom: 10.5, fetchResponses});
  const layer = new viewer.MockPixelTileLayer();
  viewer.setLayer(layer);
  viewer.setState('v', 12);
  viewer.setTargets([{x: 0, y: 0, world: 0}]);

  // Supersede: a newer refresh bumps the generation while the stale refresh's
  // fallback parent fetch is still in flight.
  const stale = viewer.performRefresh('v', 13, 'sig-stale', true);
  await spinUntil(() => viewer.fetchCalls.includes('/tiles/v/12/0/0.png?optional=1'),
    'stale refresh never requested fallback parents');
  await viewer.performRefresh('v', 11, 'sig-newer', true);
  gate.resolve();
  assert.equal(await stale, false);
  await new Promise(resolve => setImmediate(resolve));
  // Every created bitmap (stale fallback crops etc.) ended closed exactly once
  // — the superseded refresh's fallback bitmaps all leak-proof.
  assert.ok(viewer.bitmapCloseCounts.size >= 1, 'no bitmap ownership path ran');
  for (const [id, count] of viewer.bitmapCloseCounts) {
    assert.equal(count, 1, `bitmap #${id} closed ${count} times`);
  }
});

test('fresh applied fallback is uploaded then closed exactly once', async () => {
  const fetchResponses = new Map([
    ['/tiles/v/13/0/0.png?optional=1', response(204)],
    ['/tiles/v/12/0/0.png?optional=1', response()],
  ]);
  const viewer = loadViewerFunctions({zoom: 10.5, fetchResponses});
  const layer = new viewer.MockPixelTileLayer();
  viewer.setLayer(layer);
  viewer.setState('v', 12);
  viewer.setTargets([{x: 0, y: 0, world: 0}]);

  assert.equal(await viewer.performRefresh('v', 13, 'sig-fresh', true), true);
  const fallback = layer.tiles.get('fallback/v/13/0/0@0');
  assert.ok(fallback?.bitmapId, 'fresh fallback bitmap was not uploaded');
  assert.equal(viewer.bitmapCloseCounts.get(fallback.bitmapId), 1,
    `uploaded fallback bitmap #${fallback.bitmapId} did not close exactly once`);
  for (const [id, count] of viewer.bitmapCloseCounts) {
    assert.equal(count, 1, `bitmap #${id} closed ${count} times`);
  }
});

test('reused resident fallback creates or closes no fresh bitmap', async () => {
  const fetchResponses = new Map([
    ['/tiles/v/13/0/0.png?optional=1', response(204)],
    ['/tiles/v/12/0/0.png?optional=1', response()],
  ]);
  const viewer = loadViewerFunctions({zoom: 10.5, fetchResponses});
  const layer = new viewer.MockPixelTileLayer();
  const resident = {hidden: false, bitmapId: 'resident-webgl-tile'};
  layer.tiles.set('fallback/v/13/0/0@0', resident);
  viewer.setLayer(layer);
  viewer.setState('v', 12);
  viewer.setTargets([{x: 0, y: 0, world: 0}]);

  assert.equal(await viewer.performRefresh('v', 13, 'sig-reused', true), true);
  assert.strictEqual(layer.tiles.get('fallback/v/13/0/0@0'), resident,
    'reused cached fallback entry was replaced or evicted');
  assert.equal(resident.hidden, false, 'reused cached fallback entry was hidden');
  assert.equal(viewer.bitmapCreates.length, 0,
    'reused cached fallback incorrectly created a fresh bitmap');
  assert.equal(viewer.bitmapCloseCounts.size, 0,
    'reused cached fallback incorrectly closed bitmap ownership');
});

test('failed native settle schedules a bounded retry without user movement', async () => {
  const timers = [];
  let nativeFlaky = true;
  const fetchResponses = new Map([
    ['/tiles/v/13/0/0.png?optional=1', () => {
      if (nativeFlaky) throw new Error('transient');
      return response();
    }],
    ['/tiles/v/12/0/0.png?optional=1', response()],
  ]);
  const viewer = loadViewerFunctions({
    zoom: 10.6,
    fetchResponses,
    setTimeoutOverride: (callback, delay) => { if (delay >= 1000) { timers.push({callback, delay}); return timers.length; } queueMicrotask(callback); return 1; },
  });
  const layer = new viewer.MockPixelTileLayer();
  layer.tiles.set('v/12/0/0@0', {hidden: false});
  viewer.setLayer(layer);
  viewer.setState('v', 12);
  viewer.setTargets([{x: 0, y: 0, world: 0}]);

  // Settled schedule at zoom >= 10.5: coarse completes (z12), then detail z13
  // fails transiently -> fallback shown -> incomplete -> a retry timer is armed.
  await viewer.scheduleTileRefresh(true);
  for (let i = 0; i < 20 && !timers.length; i++) await new Promise(r => setImmediate(r));
  assert.ok(timers.length > 0, 'no retry timer armed after failed native settle');
  assert.equal(layer.tiles.get('fallback/v/13/0/0@0')?.hidden ?? undefined, false,
    'z12 coverage should still become visible after the failure');

  // Retry fires automatically and succeeds now that the tile loads.
  nativeFlaky = false;
  fetchResponses.set('/tiles/v/13/0/0.png?optional=1', response());
  timers[0].callback();
  await spinUntil(() => layer.tiles.get('v/13/0/0@0') && !layer.tiles.get('v/13/0/0@0').hidden,
    'automatic retry never replaced z12 with native z13');
  assert.equal(layer.hasTile('fallback/v/13/0/0@0'), false,
    'native success did not retire its z12 fallback');
});

test('retry state machine: full backoff sequence then success', async () => {
  const timers = [];
  let attempts = 0;
  const fetchResponses = new Map([
    ['/tiles/v/13/0/0.png?optional=1', () => {
      attempts++;
      if (attempts < 4) throw new Error(`transient ${attempts}`);
      return response();
    }],
    ['/tiles/v/12/0/0.png?optional=1', response()],
  ]);
  const viewer = loadViewerFunctions({
    zoom: 10.6,
    fetchResponses,
    setTimeoutOverride: (callback, delay) => { if (delay >= 1000) { timers.push({callback, delay}); return timers.length; } queueMicrotask(callback); return 1; },
  });
  const layer = new viewer.MockPixelTileLayer();
  layer.tiles.set('v/12/0/0@0', {hidden: false});
  viewer.setLayer(layer);
  viewer.setState('v', 12);
  viewer.setTargets([{x: 0, y: 0, world: 0}]);

  await viewer.scheduleTileRefresh(true);
  for (let i = 0; i < 20 && !timers.length; i++) await new Promise(r => setImmediate(r));
  assert.equal(layer.hasTile('fallback/v/13/0/0@0'), true,
    'initial failure did not show z12 coverage');

  // Fail retries #1..#3 (delays 2000/4000/8000), success on the last one.
  for (const expected of [2000, 4000, 8000]) {
    assert.equal(timers[0].delay, expected,
      `expected ${expected}ms backoff before this retry`);
    timers.shift().callback();
    for (let i = 0; i < 30; i++) await new Promise(r => setImmediate(r));
    if (expected !== 8000) assert.ok(timers.length > 0, `no retry armed after attempt with backoff ${expected}`);
  }
  await spinUntil(() => layer.tiles.get('v/13/0/0@0') && !layer.tiles.get('v/13/0/0@0').hidden,
    'final retry never revealed native z13');
  assert.equal(attempts, 4, 'unexpected total native attempt count');
});

test('successful retry settles alongside a genuinely empty 204 region', async () => {
  const timers = [];
  let nativeAttempts = 0;
  const fetchResponses = new Map([
    ['/tiles/v/13/0/0.png?optional=1', () => {
      nativeAttempts++;
      if (nativeAttempts === 1) throw new Error('transient');
      return response();
    }],
    ['/tiles/v/12/0/0.png?optional=1', response()],
    ['/tiles/v/13/2/0.png?optional=1', response(204)],
    ['/tiles/v/12/1/0.png?optional=1', response(204)],
    ['/tiles/v/11/0/0.png?optional=1', response(204)],
  ]);
  const viewer = loadViewerFunctions({
    zoom: 10.6,
    fetchResponses,
    setTimeoutOverride: (callback, delay) => {
      if (delay >= 1000) { timers.push({callback, delay}); return timers.length; }
      queueMicrotask(callback); return 1;
    },
  });
  const layer = new viewer.MockPixelTileLayer();
  layer.tiles.set('v/12/0/0@0', {hidden: false});
  viewer.setLayer(layer);
  viewer.setState('v', 12);
  viewer.setTargets([{x: 0, y: 0, world: 0}, {x: 2, y: 0, world: 0}]);

  await viewer.scheduleTileRefresh(true);
  await spinUntil(() => timers.length === 1, 'retry never armed');
  assert.equal(timers[0].delay, 2000);
  timers.shift().callback();
  for (let i = 0; i < 50; i++) await new Promise(r => setImmediate(r));

  assert.equal(nativeAttempts, 2, 'recovered native was requested more than once');
  assert.equal(timers.length, 0,
    'intentional empty 204 region kept the successful native retry incomplete');
  assert.equal(layer.tiles.get('v/13/0/0@0')?.hidden, false,
    'recovered native tile was not revealed');
  assert.equal(viewer.getState().displayedLevel, 13,
    'successful mixed native/empty retry did not settle the viewport at z13');
});

test('genuinely empty 204 cell counts as replacement coverage next to a failing sibling', async () => {
  // Same z11 parent: x=0 native ok, x=1 empty through z13/z12/z11,
  // x=2 native keeps failing but its z12 fallback is ready. The z11
  // transparency guard must retire the parent anyway.
  const timers = [];
  let failingAttempts = 0;
  const fetchResponses = new Map([
    ['/tiles/v/13/0/0.png?optional=1', response()],
    ['/tiles/v/13/1/0.png?optional=1', response(204)],
    ['/tiles/v/12/0/0.png?optional=1', response(204)],
    ['/tiles/v/13/2/0.png?optional=1', () => {
      failingAttempts++;
      if (failingAttempts <= 1) throw new Error('down');
      return response();
    }],
    ['/tiles/v/12/1/0.png?optional=1', response()],
    ['/tiles/v/11/0/0.png?optional=1', response(204)],
  ]);
  const viewer = loadViewerFunctions({
    zoom: 10.6,
    fetchResponses,
    setTimeoutOverride: (callback, delay) => {
      if (delay >= 1000) { timers.push({callback, delay}); return timers.length; }
      queueMicrotask(callback); return 1;
    },
  });
  const layer = new viewer.MockPixelTileLayer();
  layer.tiles.set('v/11/0/0@0', {hidden: false});
  viewer.setLayer(layer);
  viewer.setState('v', 11);
  viewer.setTargets([{x: 0, y: 0, world: 0}, {x: 1, y: 0, world: 0}, {x: 2, y: 0, world: 0}]);

  const refresh = viewer.scheduleTileRefresh(true);
  await spinUntil(() => timers.length === 1 && layer.hasTile('fallback/v/13/2/0@0'),
    'failing sibling never armed its retry or gained fallback coverage');

  assert.equal(layer.tiles.get('v/11/0/0@0').hidden, true,
    'z11 parent stayed visible although every visible cell had replacement coverage');
  assert.equal(layer.tiles.get('v/13/0/0@0')?.hidden, false,
    'ready native child was withheld by the empty sibling');
  assert.equal(layer.tiles.get('fallback/v/13/2/0@0')?.hidden, false,
    'transitional fallback was not revealed');
  assert.equal(timers[0].delay, 2000, 'refresh reported complete despite the failed native');

  timers.shift().callback();
  await spinUntil(() => layer.hasTile('v/13/2/0@0'), 'recovered native never revealed');
  await spinUntil(() => viewer.getState().displayedLevel === 13,
    'retry success did not settle the viewport at z13');
});

test('transient parent errors after native 204 do not count as genuine empty coverage', async () => {
  const timers = [];
  let parentsFlaky = true;

  const fetchResponses = new Map([
    ['/tiles/v/13/0/0.png?optional=1', response(204)],

    ['/tiles/v/12/0/0.png?optional=1', () => {
      if (parentsFlaky) throw new Error('z12 transient failure');
      return response();
    }],

    ['/tiles/v/11/0/0.png?optional=1', () => {
      if (parentsFlaky) throw new Error('z11 transient failure');
      return response();
    }],
  ]);

  const viewer = loadViewerFunctions({
    zoom: 10.6,
    fetchResponses,
    setTimeoutOverride: (callback, delay) => {
      if (delay >= 1000) {
        timers.push({callback, delay});
        return timers.length;
      }
      queueMicrotask(callback);
      return 1;
    },
  });

  const layer = new viewer.MockPixelTileLayer();

  // Existing coarse coverage must remain visible while parent lookup is unknown.
  layer.tiles.set('v/11/0/0@0', {hidden: false});

  viewer.setLayer(layer);
  viewer.setState('v', 11);
  viewer.setTargets([{x: 0, y: 0, world: 0}]);

  await viewer.scheduleTileRefresh(true);

  await spinUntil(
    () => timers.length === 1,
    'transient parent failures did not leave the native refresh incomplete'
  );

  // z13 was genuinely absent, but both fallback lookups failed transiently.
  // That must NOT be interpreted as transparent/genuinely-empty coverage.
  assert.equal(
    layer.tiles.get('v/11/0/0@0')?.hidden,
    false,
    'coarse parent was retired after transient parent lookup errors'
  );

  assert.equal(
    layer.hasTile('fallback/v/13/0/0@0'),
    false,
    'fallback unexpectedly appeared while both parent lookups were failing'
  );

  assert.equal(
    timers[0].delay,
    2000,
    'transient parent lookup failure should arm the normal 2s native retry'
  );

  // Parent service recovers. The existing retry should re-run fallback lookup.
  parentsFlaky = false;
  timers.shift().callback();

  await spinUntil(
    () => layer.tiles.get('fallback/v/13/0/0@0')?.hidden === false,
    'recovered parent lookup did not produce fallback coverage'
  );

  await spinUntil(
    () => viewer.getState().displayedLevel === 13,
    'recovered parent coverage did not allow the viewport to settle'
  );

  assert.equal(
    layer.tiles.get('v/11/0/0@0')?.hidden,
    true,
    'coarse parent remained visible after valid replacement coverage arrived'
  );

  assert.equal(timers.length, 0, 'retry remained armed after recovery');
});

test('superseded native-204 fallback lookup cannot retire coarse coverage', async () => {
  const fallbackGate = deferred();

  const fetchResponses = new Map([
    // First/stale viewport:
    ['/tiles/v/13/0/0.png?optional=1', response(204)],
    ['/tiles/v/12/0/0.png?optional=1', fallbackGate.promise],

    // Superseding viewport:
    ['/tiles/v/13/4/0.png?optional=1', response()],
  ]);

  const viewer = loadViewerFunctions({
    zoom: 10.6,
    fetchResponses,
  });

  const layer = new viewer.MockPixelTileLayer();

  // Coarse tile belonging to the first refresh.
  layer.tiles.set('v/11/0/0@0', {hidden: false});

  viewer.setLayer(layer);
  viewer.setState('v', 11);
  viewer.setTargets([{x: 0, y: 0, world: 0}]);

  // Start the refresh that will become stale.
  const stale = viewer.performRefresh(
    'v',
    13,
    'stale-native-204',
    true
  );

  await spinUntil(
    () => viewer.fetchCalls.includes('/tiles/v/12/0/0.png?optional=1'),
    'stale refresh never entered its parent fallback lookup'
  );

  // Start a real second refresh. performRefresh increments refreshGeneration,
  // making the first refresh stale.
  viewer.setTargets([{x: 4, y: 0, world: 0}]);

  const current = viewer.performRefresh(
    'v',
    13,
    'superseding-refresh',
    true
  );

  await spinUntil(
    () => viewer.fetchCalls.includes('/tiles/v/13/4/0.png?optional=1'),
    'superseding refresh never started'
  );

  // Only now allow the old fallback lookup to finish.
  fallbackGate.resolve(response());

  assert.equal(
    await stale,
    false,
    'superseded refresh incorrectly reported completion'
  );

  // The stale refresh must not use its late result to mark transparent
  // replacement coverage or retire its original z11 parent.
  assert.equal(
    layer.tiles.get('v/11/0/0@0')?.hidden,
    false,
    'stale refresh retired coarse coverage after being superseded'
  );

  await current;
});

test('new viewport receives a fresh retry budget after the old one is exhausted', async () => {
  const timers = [];
  let oldCalls = 0, newCalls = 0, newFlaky = true;
  const fetchResponses = new Map([
    ['/tiles/v/13/0/0.png?optional=1', () => { oldCalls++; throw new Error('old viewport down'); }],
    ['/tiles/v/12/0/0.png?optional=1', response()],
    ['/tiles/v/13/5/0.png?optional=1', () => {
      newCalls++;
      if (newFlaky) throw new Error('new viewport transient');
      return response();
    }],
    ['/tiles/v/12/2/0.png?optional=1', response()],
  ]);
  const viewer = loadViewerFunctions({
    zoom: 10.6,
    fetchResponses,
    setTimeoutOverride: (callback, delay) => {
      if (delay >= 1000) { timers.push({callback, delay}); return timers.length; }
      queueMicrotask(callback); return 1;
    },
  });
  const layer = new viewer.MockPixelTileLayer();
  viewer.setLayer(layer);
  viewer.setState('v', 12);
  viewer.setTargets([{x: 0, y: 0, world: 0}]);

  await viewer.scheduleTileRefresh(true);
  await spinUntil(() => timers.length === 1, 'old viewport retry never armed');
  for (const expected of [2000, 4000, 8000]) {
    const timer = timers.shift();
    assert.equal(timer.delay, expected);
    timer.callback();
    for (let i = 0; i < 40; i++) await new Promise(r => setImmediate(r));
  }
  assert.equal(oldCalls, 4, 'old viewport did not exhaust exactly three retries');
  assert.equal(timers.length, 0);

  viewer.setTargets([{x: 5, y: 0, world: 0}]);
  await viewer.scheduleTileRefresh(true);
  await spinUntil(() => timers.length === 1,
    'new viewport inherited the exhausted retry budget');
  assert.equal(newCalls, 1, 'new viewport initial native attempt did not run');
  assert.equal(timers[0].delay, 2000, 'new viewport did not restart backoff at 2s');
  newFlaky = false;
  timers.shift().callback();
  await spinUntil(() => layer.tiles.get('v/13/5/0@0')?.hidden === false,
    'new viewport retry did not recover native detail');
  assert.equal(newCalls, 2);
  assert.equal(timers.length, 0);
});

test('retry state machine: stops after max attempts, no infinite loop', async () => {
  const timers = [];
  let attempts = 0;
  const fetchResponses = new Map([
    ['/tiles/v/13/0/0.png?optional=1', () => { attempts++; throw new Error('always down'); }],
    ['/tiles/v/12/0/0.png?optional=1', response()],
  ]);
  const viewer = loadViewerFunctions({
    zoom: 10.6,
    fetchResponses,
    setTimeoutOverride: (callback, delay) => {
      if (delay >= 1000) { timers.push({callback, delay}); return timers.length; }
      queueMicrotask(callback); return 1;
    },
  });
  const layer = new viewer.MockPixelTileLayer();
  layer.tiles.set('v/12/0/0@0', {hidden: false});
  viewer.setLayer(layer);
  viewer.setState('v', 12);
  viewer.setTargets([{x: 0, y: 0, world: 0}]);

  await viewer.scheduleTileRefresh(true);
  await spinUntil(() => timers.length === 1, 'initial retry never scheduled');
  for (const expected of [2000, 4000, 8000]) {
    assert.equal(timers.length, 1, 'unexpected concurrent retry timer count');
    assert.equal(timers[0].delay, expected, `wrong retry delay before attempt ${attempts + 1}`);
    timers.shift().callback();
    for (let i = 0; i < 40; i++) await new Promise(r => setImmediate(r));
  }
  assert.equal(attempts, 4, 'expected initial request plus exactly three retries');
  assert.equal(timers.length, 0, 'retry #4 was scheduled after the configured maximum');
  assert.equal(layer.hasTile('fallback/v/13/0/0@0'), true,
    'z12 fallback lost during exhausted retries');
});

test('viewport change invalidates the pending retry', async () => {
  const timers = [];
  let detailCalls = 0;
  const fetchResponses = new Map([
    ['/tiles/v/13/0/0.png?optional=1', () => { detailCalls++; throw new Error('down'); }],
    ['/tiles/v/12/0/0.png?optional=1', response()],
  ]);
  const viewer = loadViewerFunctions({
    zoom: 10.6,
    fetchResponses,
    setTimeoutOverride: (callback, delay) => { if (delay >= 1000) { timers.push({callback, delay}); return timers.length; } queueMicrotask(callback); return 1; },
  });
  const layer = new viewer.MockPixelTileLayer();
  layer.tiles.set('v/12/0/0@0', {hidden: false});
  viewer.setLayer(layer);
  viewer.setState('v', 12);
  viewer.setTargets([{x: 0, y: 0, world: 0}]);

  await viewer.scheduleTileRefresh(true);
  for (let i = 0; i < 20 && !timers.length; i++) await new Promise(r => setImmediate(r));
  assert.ok(timers.length > 0, 'retry never armed');

  // Move elsewhere: superseding move changes signature + bumps generation.
  viewer.setTargets([{x: 5, y: 5, world: 1}]);
  timers[0].callback();
  for (let i = 0; i < 10; i++) await new Promise(r => setImmediate(r));
  assert.equal(detailCalls, 1, 'stale-viewport retry must not re-request natives');
});

test('archive version change invalidates the pending retry', async () => {
  const timers = [];
  let v13Calls = 0;
  const fetchResponses = new Map([
    ['/tiles/v/13/0/0.png?optional=1', () => { v13Calls++; throw new Error('down'); }],
    ['/tiles/v/12/0/0.png?optional=1', response()],
  ]);
  const viewer = loadViewerFunctions({
    zoom: 10.6,
    fetchResponses,
    setTimeoutOverride: (callback, delay) => { if (delay >= 1000) { timers.push({callback, delay}); return timers.length; } queueMicrotask(callback); return 1; },
  });
  const layer = new viewer.MockPixelTileLayer();
  layer.tiles.set('v/12/0/0@0', {hidden: false});
  viewer.setLayer(layer);
  viewer.setState('v', 12);
  viewer.setTargets([{x: 0, y: 0, world: 0}]);

  await viewer.scheduleTileRefresh(true);
  for (let i = 0; i < 20 && !timers.length; i++) await new Promise(r => setImmediate(r));

  viewer.setState('w', 13); // archive version switch invalidates everything
  timers[0].callback();
  for (let i = 0; i < 10; i++) await new Promise(r => setImmediate(r));
  assert.equal(v13Calls, 1, 'old-version retry must not fetch stale tiles');
});

test('zoom below threshold invalidates the pending retry', async () => {
  const timers = [];
  let v13Calls = 0;
  const fetchResponses = new Map([
    ['/tiles/v/13/0/0.png?optional=1', () => { v13Calls++; throw new Error('down'); }],
    ['/tiles/v/12/0/0.png?optional=1', response()],
  ]);
  const viewer = loadViewerFunctions({
    zoom: 10.6,
    fetchResponses,
    setTimeoutOverride: (callback, delay) => { if (delay >= 1000) { timers.push({callback, delay}); return timers.length; } queueMicrotask(callback); return 1; },
  });
  const layer = new viewer.MockPixelTileLayer();
  layer.tiles.set('v/12/0/0@0', {hidden: false});
  viewer.setLayer(layer);
  viewer.setState('v', 12);
  viewer.setTargets([{x: 0, y: 0, world: 0}]);

  await viewer.scheduleTileRefresh(true);
  for (let i = 0; i < 20 && !timers.length; i++) await new Promise(r => setImmediate(r));

  viewer.setZoom(10.49);
  timers[0].callback();
  for (let i = 0; i < 10; i++) await new Promise(r => setImmediate(r));
  assert.equal(v13Calls, 1, 'z13 retry ran below the native threshold');
});

test('raw zoom change above threshold invalidates the pending retry', async () => {
  const timers = [];
  let v13Calls = 0;
  const fetchResponses = new Map([
    ['/tiles/v/13/0/0.png?optional=1', () => { v13Calls++; throw new Error('down'); }],
    ['/tiles/v/12/0/0.png?optional=1', response()],
  ]);
  const viewer = loadViewerFunctions({
    zoom: 10.6,
    fetchResponses,
    setTimeoutOverride: (callback, delay) => {
      if (delay >= 1000) { timers.push({callback, delay}); return timers.length; }
      queueMicrotask(callback); return 1;
    },
  });
  const layer = new viewer.MockPixelTileLayer();
  viewer.setLayer(layer);
  viewer.setState('v', 12);
  viewer.setTargets([{x: 0, y: 0, world: 0}]);

  await viewer.scheduleTileRefresh(true);
  await spinUntil(() => timers.length === 1, 'retry never armed');
  viewer.setZoom(10.7); // same z13 target set, different raw MapLibre zoom
  timers.shift().callback();
  for (let i = 0; i < 20; i++) await new Promise(r => setImmediate(r));
  assert.equal(v13Calls, 1, 'stale retry ran after raw zoom changed above 10.5');
  assert.equal(timers.length, 0);
});

test('raw zoom change during an in-flight retry prevents further chaining', async () => {
  const timers = [], retryGate = deferred();
  let v13Calls = 0;
  const fetchResponses = new Map([
    ['/tiles/v/13/0/0.png?optional=1', () => {
      v13Calls++;
      if (v13Calls === 1) throw new Error('initial failure');
      return retryGate.promise;
    }],
    ['/tiles/v/12/0/0.png?optional=1', response()],
  ]);
  const viewer = loadViewerFunctions({
    zoom: 10.6,
    fetchResponses,
    setTimeoutOverride: (callback, delay) => {
      if (delay >= 1000) { timers.push({callback, delay}); return timers.length; }
      queueMicrotask(callback); return 1;
    },
  });
  const layer = new viewer.MockPixelTileLayer();
  viewer.setLayer(layer);
  viewer.setState('v', 12);
  viewer.setTargets([{x: 0, y: 0, world: 0}]);

  await viewer.scheduleTileRefresh(true);
  await spinUntil(() => timers.length === 1, 'retry never armed');
  timers.shift().callback();
  await spinUntil(() => v13Calls === 2, 'retry request never entered flight');
  viewer.setZoom(10.7);
  retryGate.resolve(new Error('retry failed after zoom changed'));
  for (let i = 0; i < 30; i++) await new Promise(r => setImmediate(r));
  assert.equal(timers.length, 0,
    'stale in-flight retry chained another attempt after raw zoom changed');
});

test('intentional 204 native settle does not arm transient retries', async () => {
  const timers = [];
  const fetchResponses = new Map([
    ['/tiles/v/13/0/0.png?optional=1', response(204)],
    ['/tiles/v/12/0/0.png?optional=1', response(204)],
  ]);
  const viewer = loadViewerFunctions({
    zoom: 10.6,
    fetchResponses,
    setTimeoutOverride: (callback, delay) => { if (delay >= 1000) { timers.push({callback, delay}); return timers.length; } queueMicrotask(callback); return 1; },
  });
  const layer = new viewer.MockPixelTileLayer();
  layer.tiles.set('v/12/0/0@0', {hidden: false});
  viewer.setLayer(layer);
  viewer.setState('v', 12);
  viewer.setTargets([{x: 0, y: 0, world: 0}]);

  await viewer.scheduleTileRefresh(true);
  for (let i = 0; i < 20; i++) await new Promise(r => setImmediate(r));
  assert.equal(timers.length, 0, 'all-empty region armed a transient retry');
});

test('settled view prefetches the next zoom-in level for its central tiles', async () => {
  const viewer = loadViewerFunctions({zoom: 7.4});
  const layer = new viewer.MockPixelTileLayer();
  viewer.setLayer(layer);
  viewer.setState('v', 8);
  viewer.setTargets([{x: 1, y: 1, world: 0}, {x: 2, y: 1, world: 0}]);

  viewer.prefetchNextLevel();
  assert.deepEqual(viewer.fetchCalls, [
    '/tiles/v/9/1/1.png?optional=1',
    '/tiles/v/9/2/1.png?optional=1',
  ]);
});

test('refresh reuses prefetched tiles instead of fetching them again', async () => {
  const viewer = loadViewerFunctions({zoom: 7.4});
  const layer = new viewer.MockPixelTileLayer();
  viewer.setLayer(layer);
  viewer.setState('v', 8);
  viewer.setTargets([{x: 1, y: 1, world: 0}]);

  viewer.prefetchNextLevel();
  assert.equal(viewer.fetchCalls.length, 1);
  assert.equal(await viewer.performRefresh('v', 9, 'zoomed-in', false), true);
  assert.equal(viewer.fetchCalls.length, 1, 'prefetched tile was fetched twice');
  assert.equal(layer.tiles.get('v/9/1/1@0').hidden, false);
});

test('prefetch skips already resident tiles and does nothing at native zoom', () => {
  const viewer = loadViewerFunctions({zoom: 7.4});
  const layer = new viewer.MockPixelTileLayer();
  viewer.setLayer(layer);
  viewer.setState('v', 8);
  viewer.setTargets([{x: 1, y: 1, world: 0}]);
  layer.tiles.set('v/9/1/1@0', {hidden: true});
  viewer.prefetchNextLevel();
  assert.deepEqual(viewer.fetchCalls, []);

  layer.tiles.clear();
  viewer.setZoom(11);
  viewer.prefetchNextLevel();
  assert.deepEqual(viewer.fetchCalls, []);
});

test('completed settle triggers the next-level prefetch', async () => {
  const viewer = loadViewerFunctions({zoom: 7.4});
  const layer = new viewer.MockPixelTileLayer();
  viewer.setLayer(layer);
  viewer.setState('v', null);
  viewer.setTargets([{x: 1, y: 1, world: 0}]);

  viewer.scheduleTileRefresh(true);
  await spinUntil(() => viewer.fetchCalls.includes('/tiles/v/9/1/1.png?optional=1'), 'settle never prefetched z9');
  const calls = viewer.fetchCalls;
  assert.equal(calls.at(-1), '/tiles/v/9/1/1.png?optional=1', 'prefetch must start after the visible levels');
  assert.ok(calls.indexOf('/tiles/v/8/1/1.png?optional=1') < calls.length - 1, 'detail level was not loaded before prefetch');
});

test('panning keeps the detail level already on screen', async () => {
  const viewer = loadViewerFunctions({zoom: 7.4});
  const layer = new viewer.MockPixelTileLayer();
  viewer.setLayer(layer);
  viewer.setState('v', 8);
  viewer.setTargets([{x: 1, y: 1, world: 0}]);

  viewer.scheduleTileRefresh(false);
  await spinUntil(() => viewer.fetchCalls.length > 0, 'pan never refreshed');
  assert.equal(viewer.fetchCalls[0], '/tiles/v/8/1/1.png?optional=1', 'pan dropped to the coarser moving level');
});

test('zooming into a new level still uses the coarse moving level first', async () => {
  const viewer = loadViewerFunctions({zoom: 8.4});
  const layer = new viewer.MockPixelTileLayer();
  viewer.setLayer(layer);
  viewer.setState('v', 8);
  viewer.setTargets([{x: 1, y: 1, world: 0}]);

  viewer.scheduleTileRefresh(false);
  await spinUntil(() => viewer.fetchCalls.length > 0, 'zoom never refreshed');
  assert.equal(viewer.fetchCalls[0], '/tiles/v/8/1/1.png?optional=1');
});

test('detail bias moves full resolution down to zoom 8.5 within the tile budget', () => {
  const viewer = loadViewerFunctions({zoom: 8.5, bounds: bounds(-0.01, 0.01, -0.01, 0.01)});
  assert.equal(viewer.settledDataLevel(), 9);
  viewer.setDetail(2);
  assert.equal(viewer.settledDataLevel(), 13);
  assert.equal(viewer.movingDataLevel(), 13);
});

test('detail bias steps down instead of loading thousands of tiles', () => {
  const viewer = loadViewerFunctions({zoom: 8.5, bounds: bounds(-5, 5, -5, 5)});
  viewer.setDetail(2);
  const level = viewer.settledDataLevel();
  assert.ok(level < 13, `budget should refuse z13 for a 10-degree view, got z${level}`);
  assert.ok(level >= 9, `budget must never go coarser than the unbiased level, got z${level}`);
});

test('detail preference is restored from and saved to localStorage, never the URL', () => {
  const store = new Map([['geopixels-archive:detail', '1.5']]);
  const localStorage = {
    getItem: key => store.get(key) ?? null,
    setItem: (key, value) => store.set(key, value),
    removeItem: key => store.delete(key),
  };
  const viewer = loadViewerFunctions({zoom: 9, localStorage, bounds: bounds(-0.01, 0.01, -0.01, 0.01)});
  assert.equal(viewer.getDetail(), 1.5);
  assert.equal(viewer.settledDataLevel(), 13, 'zoom 9 + 1.5 should reach full resolution');

  viewer.detailInput.value = '0';
  viewer.detailInput.oninput();
  assert.equal(viewer.getDetail(), 0);
  assert.equal(store.has('geopixels-archive:detail'), false);

  viewer.detailInput.value = '2';
  viewer.detailInput.oninput();
  assert.equal(store.get('geopixels-archive:detail'), '2');
});

test('unavailable localStorage falls back to normal detail', () => {
  const localStorage = {getItem() { throw new Error('denied'); }};
  const viewer = loadViewerFunctions({localStorage});
  assert.equal(viewer.getDetail(), 0);
});

test('theme follows a stored choice and picks the matching basemap style', () => {
  const store = new Map([['geopixels-archive:theme', 'dark']]);
  const localStorage = {getItem: key => store.get(key) ?? null, setItem: (key, value) => store.set(key, value)};
  assert.equal(loadViewerFunctions({localStorage}).mapStyleURL(), '/map-style-dark.json');
  assert.equal(loadViewerFunctions().mapStyleURL(), '/map-style.json');
});

test('theme button swaps the basemap style and re-adds the pixel layer', async () => {
  const store = new Map([['geopixels-archive:theme', 'light']]);
  const localStorage = {
    getItem: key => store.get(key) ?? null,
    setItem: (key, value) => store.set(key, value),
    removeItem: key => store.delete(key),
  };
  const versions = [{id: 'v1', label: '2026-01-01', eventCount: 1}];
  const fetchResponses = new Map([
    ['/api/versions', {status: 200, ok: true, json: async () => versions}],
  ]);
  const viewer = loadViewerFunctions({localStorage, fetchResponses});
  const map = viewer.mapInstances[0];
  await map.events.get('load')();
  const layer = map.getLayer('pixel-tiles');
  assert.ok(layer, 'load should add the pixel layer');
  assert.equal(viewer.mapStyleURL(), '/map-style.json');

  viewer.elements.get('#theme').onclick();
  const swap = map.styles.at(-1);
  assert.equal(swap.url, '/map-style-dark.json', 'theme button must load the matching style');
  assert.deepEqual({...swap.options}, {diff: false}, 'a full style reload has to skip diffing');
  assert.equal(store.get('geopixels-archive:theme'), 'dark');
  assert.equal(viewer.document.documentElement.dataset.theme, 'dark');
  assert.equal(map.getLayer('pixel-tiles'), undefined, 'a style swap drops the pixel layer');

  // The new style's load event has to put the layer back and restart the tiles.
  viewer.setBounds(bounds(0.02, 0.05));
  const fetchesBefore = viewer.fetchCalls.length;
  map.events.get('style.load')();
  assert.equal(map.getLayer('pixel-tiles'), layer, 'style.load must re-add the pixel layer');
  await spinUntil(() => viewer.fetchCalls.length > fetchesBefore,
    'style.load never restarted the tile refresh');
});

test('low power lowers the tile budget, skips prefetch and is remembered', () => {
  const store = new Map();
  const localStorage = {getItem: key => store.get(key) ?? null, setItem: (key, value) => store.set(key, value)};
  const viewer = loadViewerFunctions({zoom: 7.4, localStorage});
  const layer = new viewer.MockPixelTileLayer();
  viewer.setLayer(layer);
  viewer.setState('v', 8);
  viewer.setTargets([{x: 1, y: 1, world: 0}]);
  assert.equal(viewer.tileBudget(), 1000);

  viewer.lowPowerInput.checked = true;
  viewer.lowPowerInput.onchange();
  assert.equal(viewer.tileBudget(), 400);
  assert.equal(store.get('geopixels-archive:low-power'), '1');
  const before = viewer.fetchCalls.length;
  viewer.prefetchNextLevel();
  assert.equal(viewer.fetchCalls.length, before, 'low power must not prefetch');

  assert.equal(loadViewerFunctions({localStorage}).tileBudget(), 400, 'stored choice not restored');
});

test('re-adding the pixel layer after a style swap re-uploads its tile quad', () => {
  const source = fs.readFileSync('pixel-tile-layer.js', 'utf8');
  const context = {};
  vm.runInNewContext(`${source}\nglobalThis.Layer = PixelTileLayer;`, context);
  const gl = new Proxy({}, {get: (_, name) => (
    ['getShaderParameter', 'getProgramParameter'].includes(name) ? () => true :
    typeof name === 'string' && /^[A-Z_0-9]+$/.test(name) ? 1 : () => ({}))});
  const layer = new context.Layer();
  layer.onAdd({}, gl);
  layer._quadUploaded = true; // first render uploaded the quad
  layer.onAdd({}, gl);        // MapLibre re-adds on setStyle without onRemove
  assert.equal(layer._quadUploaded, false, 'new zero-filled buffer would never get the quad');
});

test('selection clamps to 4096 cells per side and maps lng/lat to cells', () => {
  const viewer = loadViewerFunctions();

  const one = viewer.selectionBounds({x: 10, y: 20}, {x: 10, y: 20});
  assert.equal(one.minX, 10); assert.equal(one.maxX, 10);
  assert.equal(one.minY, 20); assert.equal(one.maxY, 20);
  assert.equal(one.clamped, false);

  const east = viewer.selectionBounds({x: 0, y: 0}, {x: 5000, y: -6000});
  assert.equal(east.maxX, 4095);
  assert.equal(east.minY, -4095);
  assert.equal(east.clamped, true);
  assert.equal(east.maxX - east.minX + 1, 4096);

  const west = viewer.selectionBounds({x: 0, y: 0}, {x: -5000, y: 0});
  assert.equal(west.minX, -4095);
  assert.equal(west.clamped, true);

  // Mercator conversion shares nativeTileRange's cell maths and clamps latitude.
  const origin = viewer.cellFromLngLat({lng: 0, lat: 0});
  assert.equal(origin.x, 0); assert.equal(origin.y, 0);
  const polar = viewer.cellFromLngLat({lng: 0, lat: 89});
  const edge = viewer.cellFromLngLat({lng: 0, lat: 85.05112878});
  assert.equal(polar.y, edge.y);
});

test('scale choices above 16384 px are disabled and defaults stay low', () => {
  const viewer = loadViewerFunctions();
  const big = {minX: 0, maxX: 4095, minY: 0, maxY: 4095};
  assert.deepEqual([...viewer.allowedScales(big)], [1, 2, 4]);
  assert.equal(viewer.defaultExportScale(big), 1);
  assert.deepEqual([...viewer.allowedScales({minX: 0, maxX: 2047, minY: 0, maxY: 2047})], [1, 2, 4, 8]);
  assert.equal(viewer.defaultExportScale({minX: 0, maxX: 1023, minY: 0, maxY: 1023}), 4);
  assert.equal(viewer.defaultExportScale({minX: 0, maxX: 1024, minY: 0, maxY: 1024}), 1);

  viewer.openExportPanel(big);
  assert.deepEqual(Array.from(viewer.scaleButtons, ({scale, button}) => ({scale, disabled: button.disabled})),
    [{scale: 1, disabled: false}, {scale: 2, disabled: false}, {scale: 4, disabled: false}, {scale: 8, disabled: true}]);
  assert.equal(viewer.selectionState().scale, 1);
  viewer.scaleButtons[3].button.onclick(); // 8× disabled
  assert.equal(viewer.selectionState().scale, 1);
  viewer.scaleButtons[2].button.onclick();
  assert.equal(viewer.selectionState().scale, 4);
});

test('decodes Go-encoded RGB/RGBA PNGs and every filter type pixel-exactly', async () => {
  const viewer = loadViewerFunctions();

  for (const name of ['opaque', 'alpha', 'filters']) {
    const fixture = PNG_FIXTURES[name];
    // Fixtures mirror what the server writes: Go's encoder picks colour type 2
    // for fully opaque images and 6 once a pixel is transparent.
    assert.equal(pngHeader(fixtureBytes(name)).colourType, fixture.colourType, `${name} colour type`);
    const png = await viewer.decodePNG(fixtureBytes(name));
    assert.equal(png.width, fixture.width);
    assert.equal(png.height, fixture.height);
    assert.deepEqual([...png.pixels], fixture.rgba, `${name} decoded differently`);
  }

  // Go only picked Sub/Paeth for these rows, so the hand-built fixture (one row
  // per filter) is what proves None/Sub/Up/Average/Paeth all unfilter correctly.
  assert.deepEqual(PNG_FIXTURES.filters.filters, [0, 1, 2, 3, 4]);
  assert.ok(new Set(PNG_FIXTURES.opaque.filters).size > 1, 'Go fixture never exercised more than one filter');
  assert.ok(new Set(PNG_FIXTURES.alpha.filters).size > 1, 'Go fixture never exercised more than one filter');

  for (const name of ['tile00', 'tile10', 'tile0m1']) {
    const {marker} = PNG_FIXTURES[name];
    const png = await viewer.decodePNG(fixtureBytes(name));
    assert.equal(png.width, 256);
    assert.equal(png.height, 256);
    const at = (marker.y * 256 + marker.x) * 4;
    assert.deepEqual([...png.pixels.subarray(at, at + 4)], marker.rgba, `${name} marker pixel`);
  }
});

test('decodePNG rejects PNGs it cannot decode exactly', async () => {
  const viewer = loadViewerFunctions();
  const source = fixtureBytes('opaque');

  const badSignature = new Uint8Array(source);
  badSignature[1] = 0;
  await assert.rejects(() => viewer.decodePNG(badSignature), /Not a PNG/);
  await assert.rejects(() => viewer.decodePNG(new Uint8Array(source.subarray(0, 20))), /Truncated PNG chunk/);

  // IHDR body starts at byte 16: width, height, then bit depth at 24.
  const deep = new Uint8Array(source);
  deep[24] = 16;
  await assert.rejects(() => viewer.decodePNG(deep), /Unsupported PNG: depth 16/);

  const interlaced = new Uint8Array(source);
  interlaced[28] = 1;
  await assert.rejects(() => viewer.decodePNG(interlaced), /interlace 1/);

  // The server never writes palette PNGs; one must fail loudly, not decode wrong.
  await assert.rejects(() => viewer.decodePNG(fixtureBytes('palette')), /colour type 3/);
});

test('encodePNG upscales by nearest neighbour with valid CRCs and no canvas', async () => {
  const viewer = loadViewerFunctions({forbidCanvas: true});
  const width = 3;
  const height = 2;
  const scale = 3;
  const pixels = new Uint8Array([
    255, 0, 0, 255, 0, 255, 0, 255, 0, 0, 255, 0,
    10, 20, 30, 40, 200, 150, 100, 255, 1, 2, 3, 128,
  ]);

  const blob = await viewer.encodePNG(pixels, width, height, scale);
  assert.equal(blob.type, 'image/png');
  const bytes = Buffer.from(await blob.arrayBuffer());

  const chunks = pngChunks(bytes);
  assert.deepEqual(chunks.map(chunk => chunk.type), ['IHDR', 'IDAT', 'IEND']);
  assert.ok(chunks.every(chunk => chunk.crcOk), 'encoder wrote a bad chunk CRC');
  assert.deepEqual(pngHeader(bytes), {width: width * scale, height: height * scale, depth: 8, colourType: 6, interlace: 0});

  // Independent check: Node's zlib inflates the IDAT. The first copy of each
  // source row is filter 0 with each pixel repeated `scale` times; the other
  // copies are filter 2 (Up) with all-zero bytes, i.e. equal to the row above.
  const raw = pngRaw(bytes);
  const stride = width * scale * 4 + 1;
  assert.equal(raw.length, height * scale * stride);
  const expected = new Uint8Array(width * scale * height * scale * 4);
  for (let y = 0; y < height * scale; y++) {
    const repeat = y % scale !== 0;
    assert.equal(raw[y * stride], repeat ? 2 : 0, `row ${y} filter`);
    if (repeat) assert.ok(raw.subarray(y * stride + 1, (y + 1) * stride).every(byte => byte === 0), `row ${y} is not a pure Up repeat`);
    for (let x = 0; x < width * scale; x++) {
      const source = (Math.floor(y / scale) * width + Math.floor(x / scale)) * 4;
      const dest = (y * width * scale + x) * 4;
      expected.set(pixels.subarray(source, source + 4), dest);
      if (!repeat) assert.deepEqual([...raw.subarray(y * stride + 1 + x * 4, y * stride + 5 + x * 4)],
        [...pixels.subarray(source, source + 4)], `raw pixel ${x},${y}`);
    }
  }

  // And the viewer's own decoder reads the same thing back (round-trip).
  const decoded = await viewer.decodePNG(new Uint8Array(bytes));
  assert.equal(decoded.width, width * scale);
  assert.equal(decoded.height, height * scale);
  assert.deepEqual([...decoded.pixels], [...expected]);
  assert.equal(viewer.createdElements.filter(element => element.tagName === 'CANVAS').length, 0,
    'encoding must not create a canvas');
});

test('exportArea composites decoded tiles north-up without touching a canvas', async () => {
  const fetchResponses = new Map([
    ['/tiles/v/13/0/-1.png?optional=1', response(200, fixtureBytes('tile0m1'))],
    ['/tiles/v/13/1/-1.png?optional=1', response(204)],
    ['/tiles/v/13/0/0.png?optional=1', response(200, fixtureBytes('tile00'))],
    ['/tiles/v/13/1/0.png?optional=1', response(200, fixtureBytes('tile10'))],
  ]);
  const viewer = loadViewerFunctions({
    fetchResponses,
    forbidCanvas: true,
    createImageBitmap() { throw new Error('export must not decode through createImageBitmap'); },
  });

  const progress = [];
  const result = await viewer.exportArea({minX: 255, maxX: 256, minY: -1, maxY: 0}, 1, 'v',
    undefined, (done, total) => progress.push(`${done}/${total}`));

  assert.deepEqual([...viewer.fetchCalls].sort(), [
    '/tiles/v/13/0/-1.png?optional=1',
    '/tiles/v/13/0/0.png?optional=1',
    '/tiles/v/13/1/-1.png?optional=1',
    '/tiles/v/13/1/0.png?optional=1',
  ]);
  assert.equal(result.width, 2);
  assert.equal(result.height, 2);
  assert.equal(result.filename, 'geopixels-v-255_0-2x2@1x.png');
  assert.equal(progress.at(-1), '4/4', 'progress never reported every tile');
  // North row (cell y=0) is destination row 0: tile 0/0's bottom PNG row and
  // tile 1/0's bottom PNG row. The 204 tile stays fully transparent, and the
  // marker pixel's alpha (128) survives the composite untouched.
  assert.deepEqual([...result.pixels], [
    200, 100, 50, 255, 50, 100, 200, 128,
    240, 30, 60, 255, 0, 0, 0, 0,
  ]);
  assert.equal(progress.length, 4);

  const bytes = Buffer.from(await result.blob.arrayBuffer());
  assert.deepEqual(pngHeader(bytes), {width: 2, height: 2, depth: 8, colourType: 6, interlace: 0});
  assert.ok(pngChunks(bytes).every(chunk => chunk.crcOk));
  const roundTrip = await viewer.decodePNG(new Uint8Array(bytes));
  assert.deepEqual([...roundTrip.pixels], [...result.pixels]);
  assert.equal(viewer.createdElements.filter(element => element.tagName === 'CANVAS').length, 0,
    'export must not create a canvas');

  // Scale 2 goes through the same streamed upscale: 2x2 pixels become 4x4.
  const scaled = await viewer.exportArea({minX: 255, maxX: 256, minY: -1, maxY: 0}, 2, 'v');
  const scaledBytes = Buffer.from(await scaled.blob.arrayBuffer());
  assert.equal(scaled.filename, 'geopixels-v-255_0-2x2@2x.png');
  assert.deepEqual(pngHeader(scaledBytes), {width: 4, height: 4, depth: 8, colourType: 6, interlace: 0});
  const scaledPixels = (await viewer.decodePNG(new Uint8Array(scaledBytes))).pixels;
  const block = (x, y) => (y * 4 + x) * 4;
  for (const [x, y] of [[0, 0], [1, 0], [0, 1], [1, 1]])
    assert.deepEqual([...scaledPixels.subarray(block(x, y), block(x, y) + 4)], [200, 100, 50, 255]);
  for (const [x, y] of [[2, 0], [3, 1]])
    assert.deepEqual([...scaledPixels.subarray(block(x, y), block(x, y) + 4)], [50, 100, 200, 128]);
  for (const [x, y] of [[2, 2], [3, 3]])
    assert.deepEqual([...scaledPixels.subarray(block(x, y), block(x, y) + 4)], [0, 0, 0, 0]);
});

test('encodePNG honours an abort signal before writing rows', async () => {
  const viewer = loadViewerFunctions({forbidCanvas: true});
  const controller = new AbortController();
  controller.abort();
  await assert.rejects(() => viewer.encodePNG(new Uint8Array(16), 2, 2, 1, controller.signal),
    error => error.name === 'AbortError');
});

test('runExport downloads the canvas-free PNG under the archive version label', async () => {
  const fetchResponses = new Map([
    ['/tiles/v/13/0/0.png?optional=1', response(200, fixtureBytes('tile00'))],
  ]);
  const viewer = loadViewerFunctions({fetchResponses, forbidCanvas: true});
  viewer.setState('v', 13);
  viewer.openExportPanel({minX: 255, maxX: 255, minY: 0, maxY: 0});
  await viewer.runExport();

  assert.equal(viewer.elements.get('#status').textContent, 'Exported 1 × 1 px');
  const link = viewer.createdElements.find(element => element.tagName === 'A');
  assert.ok(link?.clicked, 'no download was triggered');
  assert.equal(link.download, 'geopixels-v-255_0-1x1@4x.png');
  assert.equal(viewer.selectionState().scale, 4);
});

test('export panel shows grid corner coordinates and copies them', async () => {
  const writes = [];
  const timers = [];
  const viewer = loadViewerFunctions({
    navigator: {clipboard: {writeText: async text => { writes.push(text); }}},
    setTimeoutOverride: callback => { timers.push(callback); return timers.length; },
  });
  viewer.openExportPanel({minX: -2, maxX: 5, minY: 3, maxY: 9});
  // North-west corner first, south-east second (one per line) — same numbers as
  // the filename. Seven-digit negative coordinates share those two lines.
  assert.equal(viewer.exportCoords.textContent, '-2,9\n5,3');
  assert.equal(viewer.coordinatesText({minX: -2, maxX: 5, minY: 3, maxY: 9}), '-2,9 5,3');
  viewer.openExportPanel({minX: -1234567, maxX: 623353, minY: -1234567, maxY: 170977});
  assert.equal(viewer.exportCoords.textContent, '-1234567,170977\n623353,-1234567');
  viewer.openExportPanel({minX: -2, maxX: 5, minY: 3, maxY: 9});

  await viewer.exportCopy.onclick();
  assert.deepEqual(writes, ['-2,9 5,3']);
  assert.equal(viewer.exportCopy.textContent, 'Copied');
  timers.forEach(callback => callback());
  assert.equal(viewer.exportCopy.textContent, 'Copy', 'Copy label never came back');

  // Insecure context (no clipboard) and a rejected write must both be harmless.
  const noClipboard = loadViewerFunctions();
  noClipboard.openExportPanel({minX: 0, maxX: 0, minY: 0, maxY: 0});
  await noClipboard.exportCopy.onclick();
  assert.equal(noClipboard.elements.get('#status').textContent, 'Could not copy coordinates');

  const rejected = loadViewerFunctions({navigator: {clipboard: {writeText: async () => { throw new Error('denied'); }}}});
  rejected.openExportPanel({minX: 0, maxX: 0, minY: 0, maxY: 0});
  await rejected.exportCopy.onclick();
  assert.equal(rejected.elements.get('#status').textContent, 'Could not copy coordinates');
});

test('a clamped selection overlay shows the exported area, not the pointer', () => {
  const viewer = loadViewerFunctions();
  const container = viewer.mapInstances[0].container;
  const pointer = (type, clientX, clientY) => container.listeners.get(type)({button: 0, pointerId: 1, clientX, clientY, preventDefault() {}});
  viewer.startSelection();
  pointer('pointerdown', 0, 0);
  pointer('pointermove', 800, 0); // ~35k cells east: far past the 4096 limit
  pointer('pointerup', 800, 0);
  const {selection} = viewer.selectionState();
  assert.equal(selection.maxX - selection.minX + 1, 4096);
  const width = parseFloat(viewer.selectionElement.style.width);
  const expected = 4096 * 25 / 6378137 * 180 / Math.PI * 100; // mock project: 100 px per degree
  assert.ok(Math.abs(width - expected) < 0.5, `overlay ${width}px, want ${expected}px`);
  assert.equal(viewer.exportPanel.hidden, false);
});

test('a failing tile aborts the other tile downloads and keeps its error visible', async () => {
  const hanging = ({init}) => new Promise((resolve, reject) => {
    init.signal.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), {name: 'AbortError'})));
  });
  // 2x1 tiles: tile 0/0 fails twice (no retry left), tile 1/0 never answers.
  const fetchResponses = new Map([
    ['/tiles/v/13/0/0.png?optional=1', response(500)],
    ['/tiles/v/13/1/0.png?optional=1', hanging],
  ]);
  const viewer = loadViewerFunctions({fetchResponses});
  viewer.setState('v', 13);
  viewer.openExportPanel({minX: 0, maxX: 300, minY: 0, maxY: 0});
  await viewer.runExport();
  const other = viewer.fetchInits.find(({url}) => url.includes('/13/1/0.png'));
  assert.ok(other, 'second tile was never requested');
  assert.equal(other.init.signal.aborted, true, 'the other download kept running');
  await new Promise(resolve => setTimeout(resolve, 0)); // let aborted workers report
  assert.match(viewer.elements.get('#status').textContent, /Tile .*500/);
  assert.equal(viewer.elements.get('#export-start').disabled, false);
});

test('cancel aborts in-flight export tiles and restores map interaction', async () => {
  const fetchResponses = new Map([
    ['/tiles/v/13/0/0.png?optional=1', ({init}) => new Promise((resolve, reject) => {
      init.signal.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), {name: 'AbortError'})));
    })],
  ]);
  const viewer = loadViewerFunctions({fetchResponses});
  const map = viewer.mapInstances[0];
  viewer.setState('v', 13);

  viewer.startSelection();
  assert.equal(map.dragPan.enabled, false);
  assert.equal(map.boxZoom.enabled, false);
  assert.equal(map.doubleClickZoom.enabled, false);
  assert.equal(viewer.selectionElement.hidden, true);

  viewer.openExportPanel({minX: 0, maxX: 0, minY: 0, maxY: 0});
  const running = viewer.runExport();
  await spinUntil(() => viewer.fetchCalls.length > 0, 'export never requested a tile');

  viewer.cancelSelection();
  assert.equal(map.dragPan.enabled, true);
  assert.equal(map.boxZoom.enabled, true);
  assert.equal(map.doubleClickZoom.enabled, true);
  assert.equal(viewer.selectionState().selecting, false);
  await running;
  assert.equal(viewer.fetchInits[0].init.signal.aborted, true);
  assert.equal(viewer.selectionElement.hidden, true);
  assert.equal(viewer.exportPanel.hidden, true);
  assert.equal(viewer.elements.get('#status').textContent, 'Export cancelled');
});
