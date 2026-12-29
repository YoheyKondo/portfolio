// 縦画面の主人公。髪、身頃、関節ごとの clip と再描画を避け、重なり順のまま一度で送る。
(function () {
  'use strict';

  const W = 264, H = 444, TOP = 104, LEFT = 18, WIDTH = 2048;
  const identity = [1, 0, 0, 1, 0, 0];
  const quad = [0, 1, 3, 0, 3, 2];

  // 等倍の原画はそのまま残す。縦画面で使う最大倍率より少し大きく、選択中の一人だけをまとめる。
  function layout(m) {
    const pages = [{ name: 'atlas', img: m.atlas, scale: 0.5 }];
    for (const [name, frame] of Object.entries(m.frames)) {
      pages.push({ name, img: frame.body, scale: m.poses[name].scale * 2 });
    }
    pages.sort((a, b) => b.img.height * b.scale - a.img.height * a.scale);
    let x = 0, y = 0, row = 0;
    const map = {};
    for (const page of pages) {
      const { name, img, scale } = page;
      const w = Math.ceil(img.width * scale), h = Math.ceil(img.height * scale);
      if (x + w + 6 > WIDTH) { x = 0; y += row; row = 0; }
      if (w + 6 > WIDTH || y + h + 6 > WIDTH) throw new Error('姿勢の絵が描画領域を超えています');
      map[name] = { x: x + 3, y: y + 3, w, h };
      x += w + 6;
      row = Math.max(row, h + 6);
    }
    return { pages, map, height: y + row };
  }

  function indices(mesh) {
    if (mesh.indices) return mesh.indices;
    const list = [], n = mesh.cols + 1;
    for (let y = 0; y < mesh.rows; y++) {
      for (let x = 0; x < mesh.cols; x++) {
        const i = y * n + x;
        list.push(i, i + 1, i + n + 1, i, i + n + 1, i + n);
      }
    }
    mesh.indices = list;
    return list;
  }

  function geometry(U, m, page) {
    const order = m.rig.parts.slice().sort((a, b) => a.z - b.z);
    const atlas = page.map.atlas;
    const parts = order.map((p) => {
      const [u, v, w, h, x, y] = m.sources.get(p.id).rect;
      const rect = [[x, y], [x + w, y], [x, y + h], [x + w, y + h]];
      return { p, rect, u: atlas.x + (u - x) / 2, v: atlas.y + (v - y) / 2 };
    });
    const locks = parts.filter(({ p }) => m.sources.get(p.id).flow);
    const buffer = new Float32Array(4096 * 8);
    let n;
    function emit(src, dst, list, mat, x, y, sx, sy, box) {
      const [a, b, c, d, e, f] = mat;
      const l = (box.x - 1) / WIDTH, t = (box.y - 1) / page.height;
      const r = (box.x + box.w + 1) / WIDTH, bottom = (box.y + box.h + 1) / page.height;
      if (n + list.length * 8 > buffer.length) throw new Error('頂点数の上限を超えています');
      for (let j = 0; j < list.length; j++) {
        const i = list[j], q = dst[i];
        buffer[n++] = (a * q[0] + c * q[1] + e + LEFT) * 2 / W - 1;
        buffer[n++] = 1 - (b * q[0] + d * q[1] + f + TOP) * 2 / H;
        buffer[n++] = (x + src[i][0] * sx) / WIDTH;
        buffer[n++] = (y + src[i][1] * sy) / page.height;
        buffer[n++] = l; buffer[n++] = t; buffer[n++] = r; buffer[n++] = bottom;
      }
    }
    function part({ p, rect, u, v }, shift) {
      if (!p.visible) return;
      let mat = shift ? U.multiply(shift, p.sheet) : p.sheet;
      let mesh = p.mesh;
      if (!mesh && p.grid && p.strand?.points) {
        mesh = p.grid;
        const points = mesh.src.map(([x, y]) => U.apply(p.anchor, x, y));
        mesh.dst = U.skinToChain(points, p.strand.restWorld, p.strand.points);
        mat = identity;
      }
      if (mesh) emit(mesh.src, mesh.dst, indices(mesh), mat, u, v, 0.5, 0.5, atlas);
      else emit(rect, rect, quad, mat, u, v, 0.5, 0.5, atlas);
    }
    return (frame) => {
      n = 0;
      if (!frame) {
        for (const item of parts) part(item);
      } else {
        const { key, dst, tilt, heel, nape } = frame, def = m.poses[key.pose], box = page.map[key.pose];
        const hair = () => {
          if (!def.nape) return;
          const root = m.rig.sheetPoint('head', ...m.nape);
          const shift = U.translate(nape[0] - root[0], nape[1] - root[1]);
          for (const item of locks) part(item, shift);
        };
        if (def.behind) hair();
        const x = def.crown ? key.x - def.crown[0] * def.scale : def.left;
        const y = def.crown ? key.y - def.crown[1] * def.scale : 267 - def.base * def.scale;
        const mat = tilt ? U.multiply(U.translate(...heel), U.multiply(U.rotate(tilt), U.translate(-heel[0], -heel[1]))) : identity;
        const img = m.frames[key.pose].body;
        const sx = box.w / (def.scale * img.width), sy = box.h / (def.scale * img.height);
        key.indices ??= key.faces.flat();
        emit(key.src, dst, key.indices, mat, box.x - x * sx, box.y - y * sy, sx, sy, box);
        if (!def.behind) hair();
      }
      return buffer.subarray(0, n);
    };
  }

  // 各姿勢の外周の三角形は絵よりも大きい。透明な余白で止め、隣の姿勢の画素を拾わない。
  function device() {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl', { alpha: true, antialias: false, depth: false, stencil: false, premultipliedAlpha: true });
    if (!gl || !gl.createShader || gl.getParameter(gl.MAX_TEXTURE_SIZE) < WIDTH) return null;
    canvas.addEventListener('webglcontextlost', () => { active = render = gpu = null; });
    const program = gl.createProgram();
    function attach(kind, source) {
      const shader = gl.createShader(kind);
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      gl.attachShader(program, shader);
      gl.deleteShader(shader);
    }
    const precision = gl.getShaderPrecisionFormat(gl.FRAGMENT_SHADER, gl.HIGH_FLOAT)?.precision ? 'highp' : 'mediump';
    const shared = 'varying ' + precision + ' vec2 uv; varying ' + precision + ' vec4 bounds;';
    attach(gl.VERTEX_SHADER, shared + 'attribute vec4 pos; attribute vec4 box; void main(){gl_Position=vec4(pos.xy,0.,1.);uv=pos.zw;bounds=box;}');
    attach(gl.FRAGMENT_SHADER, shared + 'uniform lowp sampler2D art; void main(){gl_FragColor=texture2D(art,clamp(uv,bounds.xy,bounds.zw));}');
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return null;
    gl.useProgram(program);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, 4096 * 32, gl.DYNAMIC_DRAW);
    for (const [i, name] of ['pos', 'box'].entries()) {
      const attr = gl.getAttribLocation(program, name);
      gl.enableVertexAttribArray(attr);
      gl.vertexAttribPointer(attr, 4, gl.FLOAT, false, 32, i * 16);
    }
    gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    return { canvas, gl };
  }

  // 端末ごとに一つ。使えない端末やコンテキスト喪失時には同じ関節で Canvas 2D に戻す。
  let gpu, active, render;
  function prepare(U, m) {
    if (!m.atlas || active === m || gpu === null) return;
    try {
      if (!gpu) gpu = device();
      if (!gpu) return;
      const { gl } = gpu, page = layout(m);
      const tile = document.createElement('canvas');
      tile.width = WIDTH;
      tile.height = page.height;
      const g = tile.getContext('2d');
      g.imageSmoothingQuality = 'high';
      for (const { name, img } of page.pages) {
        const { x, y, w, h } = page.map[name];
        g.drawImage(img, x, y, w, h);
      }
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, tile);
      tile.width = tile.height = 1;
      if (gl.getError() !== gl.NO_ERROR) throw new Error('画像を転送できません');
      render = geometry(U, m, page);
      active = m;
    } catch { active = render = gpu = null; }
  }

  function draw(g, m, frame, k, ox, oy) {
    // 静止画だけなら一枚をそのまま転送する方が小さく済む。
    if (frame && frame.dst === frame.key.src && !frame.sway) return false;
    if (active !== m || !gpu || k > 2.2 || gpu.gl.isContextLost()) return false;
    try {
      const { canvas, gl } = gpu;
      const density = Math.min(k, 2);
      const w = Math.ceil(W * density), h = Math.ceil(H * density);
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
        gl.viewport(0, 0, w, h);
      }
      const data = render(frame);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, data);
      gl.drawArrays(gl.TRIANGLES, 0, data.length / 8);
      g.save();
      try {
        g.setTransform(k, 0, 0, k, k * ox, k * oy);
        g.drawImage(canvas, -LEFT, -TOP, W, H);
      } finally { g.restore(); }
      return true;
    } catch { active = render = gpu = null; return false; }
  }

  const api = { geometry, layout, prepare, draw };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else window.KUBatch = api;
})();
