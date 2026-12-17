/* Drawing engine: paper, pens, sticky notes, selection and previews. */
/* ---------- canvas drawing ---------- */
let canvas, ctx, drawing = false, currentTool = 'pen';
const TEMPLATES = [
  ['blank', 'En blanco'], ['lines', 'Líneas'], ['grid', 'Cuadrícula'], ['dots', 'Puntos'],
];
const PAPER_SIZES = {
  a5: [559, 794], a4: [794, 1123], letter: [816, 1056], a3: [1123, 1587],
};

const CONTINUOUS_PAGE_HEIGHT = 960;
let paperDefaults = loadData('paperDefaults', {
  bg:'#FFFFFF', template:'blank', paperSize:'a5', orientation:'portrait',
});

function savePaperDefaults(){
  const {bg, template, paperSize = 'auto', orientation = 'portrait'} = currentNote;
  const defaults = {bg, template, paperSize, orientation};
  if(!storeData('paperDefaults', defaults)) return;
  paperDefaults = defaults;
  document.getElementById('paperPreferenceStatus').textContent = 'Preferencias guardadas en este dispositivo.';
}

// Sheets wider than the screen are shown smaller. What is saved keeps the size of the sheet.
let sheetScale = 1;
function fitSheet(){
  const sheet = document.getElementById('canvasWrap');
  const workspace = document.getElementById('noteWorkspace'), style = getComputedStyle(workspace);
  const room = workspace.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
  sheetScale = Math.max(.3, Math.min(1, room / sheet.offsetWidth)) || 1;
  const small = sheetScale < 1;
  sheet.style.transform = small ? 'scale(' + sheetScale + ')' : '';
  // The room a shrunken sheet leaves free is not scrolled.
  sheet.style.marginRight = small ? sheet.offsetWidth * (sheetScale - 1) + 'px' : '';
  sheet.style.marginBottom = small ? sheet.offsetHeight * (sheetScale - 1) + 'px' : '';
}
function applyPaperFormat(){ sizeSheet(); fitSheet(); }
function sizeSheet(){
  const sheet = document.getElementById('canvasWrap');
  const landscape = currentNote.orientation === 'landscape';
  if(currentNote.paperSize === 'continuous'){
    sheet.style.width = (landscape ? 1123 : 794) + 'px';
    currentNote.continuousHeight ||= CONTINUOUS_PAGE_HEIGHT;
    sheet.style.height = currentNote.continuousHeight + 'px';
    return;
  }
  const size = PAPER_SIZES[currentNote.paperSize];
  if(!size){
    sheet.style.width = '';
    sheet.style.height = '';
    return;
  }
  const [width, height] = size;
  sheet.style.width = (landscape ? height : width) + 'px';
  sheet.style.height = (landscape ? width : height) + 'px';
}

function layoutDrawingCanvas(){
  const sheet = document.getElementById('canvasWrap');
  const workspace = document.getElementById('noteWorkspace');
  const continuous = currentNote.paperSize === 'continuous';
  const visibleTop = Math.max(0, workspace.scrollTop - sheet.offsetTop) / sheetScale, visibleHeight = Math.ceil(workspace.clientHeight / sheetScale);
  if(continuous && visibleTop + visibleHeight + 180 > currentNote.continuousHeight){
    const needed = visibleTop + visibleHeight + 180;
    currentNote.continuousHeight = Math.ceil(needed / CONTINUOUS_PAGE_HEIGHT) * CONTINUOUS_PAGE_HEIGHT;
    sheet.style.height = currentNote.continuousHeight + 'px';
    fitSheet();
  }
  const top = continuous ? visibleTop : 0;
  const width = sheet.clientWidth;
  const height = continuous ? Math.min(sheet.clientHeight - top, visibleHeight) : sheet.clientHeight;
  if(canvas.width !== width * 2) canvas.width = width * 2;
  if(canvas.height !== height * 2) canvas.height = height * 2;
  canvas.style.width = width + 'px';
  canvas.style.height = height + 'px';
  canvas.style.top = top + 'px';
  ctx.setTransform(2, 0, 0, 2, 0, -top * 2);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
}

function changePaperFormat(){
  commitIfFloating();
  currentNote.paperSize = document.getElementById('paperSize').value;
  currentNote.orientation = document.getElementById('paperOrientation').value;
  document.getElementById('paperOrientation').disabled = currentNote.paperSize === 'auto';
  applyPaperFormat();
  setupCanvas();
  redrawStrokes();
}

const PEN_TYPES = [
  {id:'lapiz', label:'Lápiz', width:1.6, alpha:0.75},
  {id:'boli', label:'Bolígrafo', width:2.6, alpha:1},
  {id:'pincel', label:'Pincel', width:8, alpha:0.9}
];
const STICKY_TAB_COLORS = ['#FFD166','#FF8FA3','#8ECDDD','#B8E986','#C9A7EB'];
const STICKY_SQUARE_COLORS = ['#FFF59D','#FFAB91','#A5D6A7','#90CAF9','#F48FB1'];

let currentPenType = 'boli';
let currentPenColor = '#14171C';
let currentPenWidth = 2.6;
let currentPenAlpha = 1;
let currentHLColor = '#FFF176';
let currentTabColor = STICKY_TAB_COLORS[0];
let currentSquareColor = STICKY_SQUARE_COLORS[0];
let selectedStickyId = null;

// selection/move tool state
let selMode = 'idle'; // idle | drawing | dragging | floating
let selStart = null, selBox = null, dragAnchor = null;
let floatingDX = 0, floatingDY = 0;
let liftedStrokeRefs = [], liftedTextRefs = [];

// undo/redo
let undoStack = [], redoStack = [];
function snapshotState(){
  return JSON.stringify({
    strokes: currentNote.strokes,
    texts: (currentNote.texts||[]).map(t=>({x:t.x,y:t.y,text:t.text})),
    stickies: (currentNote.stickies||[]).map(s=>({id:s.id,type:s.type,x:s.x,y:s.y,w:s.w,h:s.h,color:s.color,text:s.text}))
  });
}
function pushUndoSnapshot(){
  undoStack.push(snapshotState());
  if(undoStack.length>40) undoStack.shift();
  redoStack = [];
  updateUndoRedoButtons();
}
function restoreSnapshot(json){
  const data = JSON.parse(json);
  currentNote.strokes = data.strokes;
  currentNote.texts = data.texts;
  currentNote.stickies = data.stickies;
  liftedStrokeRefs = []; liftedTextRefs = []; selMode = 'idle'; selBox = null;
  redrawStrokes(); rebuildTextLayer(); rebuildStickiesLayer(); renderSelOverlay();
}
function doUndo(){
  if(!undoStack.length) return;
  redoStack.push(snapshotState());
  restoreSnapshot(undoStack.pop());
  updateUndoRedoButtons();
}
function doRedo(){
  if(!redoStack.length) return;
  undoStack.push(snapshotState());
  restoreSnapshot(redoStack.pop());
  updateUndoRedoButtons();
}
function updateUndoRedoButtons(){
  const u = document.getElementById('btnUndo'), r = document.getElementById('btnRedo');
  if(u) u.style.opacity = undoStack.length ? '1' : '.35';
  if(r) r.style.opacity = redoStack.length ? '1' : '.35';
}

function setupCanvas(){
  canvas = document.getElementById('noteCanvas');
  ctx = canvas.getContext('2d');
  layoutDrawingCanvas();
  selMode = 'idle'; selBox = null; liftedStrokeRefs = []; liftedTextRefs = []; floatingDX = 0; floatingDY = 0;
  renderSelOverlay();

  const workspace = document.getElementById('noteWorkspace');
  let panStart = null;
  canvas.onpointerdown = e=>{
    if(currentTool === 'pan'){
      if(e.pointerType === 'mouse' && e.button === 0){
        panStart = {x:e.clientX, y:e.clientY, left:workspace.scrollLeft, top:workspace.scrollTop};
        canvas.setPointerCapture(e.pointerId);
      }
      return;
    }
    if(selectedStickyId) deselectStickies();
    const p = getPos(e);
    if(currentTool === 'text' || currentTool === 'posittab' || currentTool === 'positsquare') return;
    if(currentTool === 'select'){ handleSelectDown(p); return; }
    drawing = true;
    pushUndoSnapshot();
    let strokeObj;
    if(currentTool === 'highlighter'){
      strokeObj = {tool:'highlighter', color: currentHLColor, width:16, alpha:0.38, points:[p]};
    } else if(currentTool === 'eraser'){
      strokeObj = {tool:'eraser', width:24, points:[p]};
    } else {
      strokeObj = {tool:'pen', color: currentPenColor, width: currentPenWidth, alpha: currentPenAlpha, points:[p]};
    }
    currentNote.strokes.push(strokeObj);
    canvas.setPointerCapture(e.pointerId);
    redrawStrokes();
  };
  canvas.onpointermove = e=>{
    if(panStart){
      workspace.scrollLeft = panStart.left + panStart.x - e.clientX;
      workspace.scrollTop = panStart.top + panStart.y - e.clientY;
      return;
    }
    const p = getPos(e);
    if(currentTool === 'select'){ handleSelectMove(p); return; }
    if(!drawing) return;
    currentNote.strokes[currentNote.strokes.length-1].points.push(p);
    redrawStrokes();
  };
  canvas.onpointerup = e=>{
    panStart = null;
    if(currentTool === 'select'){ handleSelectUp(); return; }
    drawing = false;
  };
  canvas.onpointercancel = canvas.onpointerup;
  canvas.onpointerleave = ()=>{ if(currentTool !== 'select') drawing = false; };
  canvas.onclick = e=>{
    const wrap = document.getElementById('canvasWrap').getBoundingClientRect();
    const x = (e.clientX - wrap.left) / sheetScale, y = (e.clientY - wrap.top) / sheetScale;
    if(currentTool === 'text'){ pushUndoSnapshot(); addTextBox(x,y,''); }
    else if(currentTool === 'posittab'){ addSticky('tab', x, y); }
    else if(currentTool === 'positsquare'){ addSticky('square', x, y); }
  };
}
function getPos(e){ const r = document.getElementById('canvasWrap').getBoundingClientRect(); return {x: (e.clientX - r.left) / sheetScale, y: (e.clientY - r.top) / sheetScale}; }

function drawStroke(s, dx, dy){
  ctx.save();
  if(s.tool === 'eraser'){
    ctx.globalCompositeOperation = 'destination-out';
    ctx.globalAlpha = 1;
    ctx.strokeStyle = 'rgba(0,0,0,1)';
    ctx.fillStyle = 'rgba(0,0,0,1)';
    ctx.lineWidth = s.width;
  } else {
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = s.alpha !== undefined ? s.alpha : 1;
    ctx.strokeStyle = s.color || '#14171C';
    ctx.fillStyle = s.color || '#14171C';
    ctx.lineWidth = s.width || 2.6;
  }
  ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  const pts = s.points;
  if(pts.length < 2){
    if(pts.length === 1){
      ctx.beginPath();
      ctx.arc(pts[0].x+dx, pts[0].y+dy, (s.width||2.6)/2, 0, Math.PI*2);
      ctx.fill();
    }
    ctx.restore();
    return;
  }
  ctx.beginPath();
  ctx.moveTo(pts[0].x+dx, pts[0].y+dy);
  pts.forEach(p=> ctx.lineTo(p.x+dx, p.y+dy));
  ctx.stroke();
  ctx.restore();
}
function redrawStrokes(){
  // clearRect only wipes the drawing layer (transparent canvas);
  // the paper color and template live underneath as CSS, so they're never touched.
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.restore();
  currentNote.strokes.forEach(s=>{
    const lifted = liftedStrokeRefs.includes(s);
    drawStroke(s, lifted ? floatingDX : 0, lifted ? floatingDY : 0);
  });
}
function clearCanvas(){
  // Only wipes drawing + text + stickies. Background color and template are locked and stay untouched.
  pushUndoSnapshot();
  currentNote.strokes = [];
  currentNote.texts = [];
  currentNote.stickies = [];
  liftedStrokeRefs = []; liftedTextRefs = [];
  selMode = 'idle'; selBox = null; floatingDX = 0; floatingDY = 0;
  redrawStrokes();
  rebuildTextLayer();
  rebuildStickiesLayer();
  renderSelOverlay();
}
function commitIfFloating(){
  if(selMode === 'floating' || selMode === 'dragging'){ commitFloatingSelection(); selMode = 'idle'; }
}
function setTool(t){
  if(t === 'eraser' && (selMode === 'floating' || selMode === 'dragging')){
    pushUndoSnapshot();
    deleteFloatingSelection();
  } else {
    commitIfFloating();
  }
  currentTool = t;
  closeAllToolPanels();
  updateToolButtons();
}
function updateToolButtons(){
  document.getElementById('noteWorkspace').classList.toggle('is-panning', currentTool === 'pan');
  ['pen','highlighter','eraser','text','select','posittab','positsquare','pan'].forEach(id=>{
    const btn = document.getElementById('tool-'+id);
    if(!btn) return;
    const isOn = id === currentTool;
    btn.classList.toggle('on', isOn);
    btn.setAttribute('aria-pressed', String(isOn));
  });
  document.querySelector('#tool-pen use').setAttribute('href', '#icon-' + currentPenType);
  const pd = document.getElementById('penColorDot'); if(pd) pd.style.background = currentPenColor;
  const hd = document.getElementById('hlColorDot'); if(hd) hd.style.background = currentHLColor;
  const td = document.getElementById('tabColorDot'); if(td) td.style.background = currentTabColor;
  const sd = document.getElementById('squareColorDot'); if(sd) sd.style.background = currentSquareColor;
}
function selectPenTool(){ setTool('pen'); }
function selectHighlighterTool(){ setTool('highlighter'); }
function selectSelectTool(){ setTool('select'); }
function selectPositTabTool(){ setTool('posittab'); }
function selectPositSquareTool(){ setTool('positsquare'); }

/* ---------- pen / highlighter / posit option panels ---------- */
function closeAllToolPanels(){
  ['penPanel','highlighterPanel','stylePanel','positTabPanel','positSquarePanel','colorPickerPanel'].forEach(id=>{
    document.getElementById(id).classList.remove('open');
  });
}
function openPenPanel(){ buildPenPanel(); closeAllToolPanels(); document.getElementById('penPanel').classList.add('open'); }
function closePenPanel(){ document.getElementById('penPanel').classList.remove('open'); }
function updatePenChip(){
  document.getElementById('penChipSwatch').style.background = currentPenColor;
  document.getElementById('penChipHex').textContent = currentPenColor.toUpperCase();
  const pd = document.getElementById('penColorDot'); if(pd) pd.style.background = currentPenColor;
}
function updatePenPreview(){
  const el = document.getElementById('penWidthPreview');
  const size = Math.max(6, Math.min(34, currentPenWidth*1.6));
  el.style.width = size+'px'; el.style.height = size+'px';
  el.style.background = currentPenColor; el.style.opacity = currentPenAlpha;
}
function buildPenPanel(){
  const tr = document.getElementById('penTypeRow');
  tr.innerHTML = '';
  PEN_TYPES.forEach(pt=>{
    const d = document.createElement('button');
    d.type = 'button';
    d.className = 'type-opt' + (currentPenType===pt.id ? ' active' : '');
    d.title = pt.label;
    d.setAttribute('aria-label', pt.label);
    d.setAttribute('aria-pressed', String(currentPenType === pt.id));
    const icon = document.querySelector('#tool-pen svg').cloneNode(true);
    icon.querySelector('use').setAttribute('href', '#icon-' + pt.id);
    d.appendChild(icon);
    d.onclick = ()=>{
      commitIfFloating(); currentPenType = pt.id; currentPenWidth = pt.width; currentPenAlpha = pt.alpha;
      currentTool='pen'; updateToolButtons(); buildPenPanel();
    };
    tr.appendChild(d);
  });
  document.getElementById('penWidthSlider').value = currentPenWidth;
  document.getElementById('penAlphaSlider').value = Math.round(currentPenAlpha*100);
  document.getElementById('penAlphaValue').textContent = Math.round(currentPenAlpha*100)+'%';
  updatePenChip();
  updatePenPreview();
}
function openHighlighterPanel(){ buildHLPanel(); closeAllToolPanels(); document.getElementById('highlighterPanel').classList.add('open'); }
function closeHighlighterPanel(){ document.getElementById('highlighterPanel').classList.remove('open'); }
function updateHLChip(){
  document.getElementById('hlChipSwatch').style.background = currentHLColor;
  document.getElementById('hlChipHex').textContent = currentHLColor.toUpperCase();
  const hd = document.getElementById('hlColorDot'); if(hd) hd.style.background = currentHLColor;
}
function buildHLPanel(){ updateHLChip(); }

function openPositTabPanel(){ buildTabPanel(); closeAllToolPanels(); document.getElementById('positTabPanel').classList.add('open'); }
function closePositTabPanel(){ document.getElementById('positTabPanel').classList.remove('open'); }
function updateChip(prefix, color){
  const sw = document.getElementById(prefix+'ChipSwatch');
  const hx = document.getElementById(prefix+'ChipHex');
  if(sw) sw.style.background = color;
  if(hx) hx.textContent = color.toUpperCase();
}
function buildTabPanel(){
  const cr = document.getElementById('tabColorRow'); cr.innerHTML = '';
  STICKY_TAB_COLORS.forEach(c=>{
    const d = document.createElement('button');
    d.type = 'button';
    d.setAttribute('aria-label', 'Color ' + c);
    d.className = 'swatch' + (currentTabColor===c ? ' active' : '');
    d.style.background = c;
    d.onclick = ()=>{ commitIfFloating(); currentTabColor = c; currentTool='posittab'; updateToolButtons(); buildTabPanel(); };
    cr.appendChild(d);
  });
  updateChip('tab', currentTabColor);
}
function openPositSquarePanel(){ buildSquarePanel(); closeAllToolPanels(); document.getElementById('positSquarePanel').classList.add('open'); }
function closePositSquarePanel(){ document.getElementById('positSquarePanel').classList.remove('open'); }
function buildSquarePanel(){
  const cr = document.getElementById('squareColorRow'); cr.innerHTML = '';
  STICKY_SQUARE_COLORS.forEach(c=>{
    const d = document.createElement('button');
    d.type = 'button';
    d.setAttribute('aria-label', 'Color ' + c);
    d.className = 'swatch' + (currentSquareColor===c ? ' active' : '');
    d.style.background = c;
    d.onclick = ()=>{ commitIfFloating(); currentSquareColor = c; currentTool='positsquare'; updateToolButtons(); buildSquarePanel(); };
    cr.appendChild(d);
  });
  updateChip('square', currentSquareColor);
}

/* ---------- full color picker ---------- */
let cpTarget = 'pen', cpHue = 0, cpSat = 0, cpVal = 0;
function hexToRgb(hex){
  hex = hex.replace('#','');
  if(hex.length===3) hex = hex.split('').map(c=>c+c).join('');
  const num = parseInt(hex,16);
  return { r:(num>>16)&255, g:(num>>8)&255, b:num&255 };
}
function rgbToHex(r,g,b){ return '#' + [r,g,b].map(v=>Math.round(Math.max(0,Math.min(255,v))).toString(16).padStart(2,'0')).join('').toUpperCase(); }
function rgbToHsv(r,g,b){
  r/=255; g/=255; b/=255;
  const max=Math.max(r,g,b), min=Math.min(r,g,b), d=max-min;
  let h=0;
  if(d!==0){
    if(max===r) h = 60*(((g-b)/d)%6);
    else if(max===g) h = 60*((b-r)/d+2);
    else h = 60*((r-g)/d+4);
  }
  if(h<0) h+=360;
  return { h, s: max===0?0:d/max, v: max };
}
function hsvToRgb(h,s,v){
  const c=v*s, x=c*(1-Math.abs((h/60)%2-1)), m=v-c;
  let r=0,g=0,b=0;
  if(h<60){r=c;g=x;b=0;} else if(h<120){r=x;g=c;b=0;} else if(h<180){r=0;g=c;b=x;}
  else if(h<240){r=0;g=x;b=c;} else if(h<300){r=x;g=0;b=c;} else {r=c;g=0;b=x;}
  return { r:(r+m)*255, g:(g+m)*255, b:(b+m)*255 };
}
function drawColorSquare(hue){
  const cv = document.getElementById('cpSquare');
  const c = cv.getContext('2d');
  const w = cv.width, h = cv.height;
  const hc = hsvToRgb(hue,1,1);
  const hueColor = 'rgb('+Math.round(hc.r)+','+Math.round(hc.g)+','+Math.round(hc.b)+')';
  c.clearRect(0,0,w,h);
  const satGrad = c.createLinearGradient(0,0,w,0);
  satGrad.addColorStop(0,'#fff'); satGrad.addColorStop(1,hueColor);
  c.fillStyle = satGrad; c.fillRect(0,0,w,h);
  const valGrad = c.createLinearGradient(0,0,0,h);
  valGrad.addColorStop(0,'rgba(0,0,0,0)'); valGrad.addColorStop(1,'#000');
  c.fillStyle = valGrad; c.fillRect(0,0,w,h);
}
function updateCpThumb(){
  const cv = document.getElementById('cpSquare');
  const thumb = document.getElementById('cpSquareThumb');
  thumb.style.left = (cpSat*cv.clientWidth)+'px';
  thumb.style.top = ((1-cpVal)*cv.clientHeight)+'px';
  const rgb = hsvToRgb(cpHue,cpSat,cpVal);
  thumb.style.background = rgbToHex(rgb.r,rgb.g,rgb.b);
}
function updateCpRgbFields(r,g,b){
  document.getElementById('cpR').value = Math.round(r);
  document.getElementById('cpG').value = Math.round(g);
  document.getElementById('cpB').value = Math.round(b);
}
function openColorPicker(target){
  cpTarget = target;
  const baseHex = target==='paper' ? currentNote.bg : target==='pen' ? currentPenColor : target==='highlighter' ? currentHLColor : target==='tab' ? currentTabColor : currentSquareColor;
  const rgb = hexToRgb(baseHex);
  const hsv = rgbToHsv(rgb.r, rgb.g, rgb.b);
  cpHue = hsv.h; cpSat = hsv.s; cpVal = hsv.v;
  const cv = document.getElementById('cpSquare');
  cv.width = cv.clientWidth || 280; cv.height = 150;
  document.getElementById('cpHue').value = Math.round(cpHue);
  drawColorSquare(cpHue);
  updateCpThumb();
  updateCpRgbFields(rgb.r, rgb.g, rgb.b);
  closeAllToolPanels();
  document.getElementById('colorPickerPanel').classList.add('open');
}
function closeColorPicker(){
  document.getElementById('colorPickerPanel').classList.remove('open');
  if(cpTarget === 'paper') openPanel();
}
function applyPickedColor(){
  const r = +document.getElementById('cpR').value || 0;
  const g = +document.getElementById('cpG').value || 0;
  const b = +document.getElementById('cpB').value || 0;
  const hex = rgbToHex(r,g,b);
  if(cpTarget === 'paper'){
    currentNote.bg = hex;
    applyBackground();
    closeColorPicker();
    return;
  }
  if(cpTarget === 'pen'){ currentPenColor = hex; currentTool = 'pen'; updateToolButtons(); }
  else if(cpTarget === 'highlighter'){ currentHLColor = hex; currentTool = 'highlighter'; updateToolButtons(); }
  else if(cpTarget === 'tab'){ currentTabColor = hex; currentTool = 'posittab'; updateToolButtons(); }
  else { currentSquareColor = hex; currentTool = 'positsquare'; updateToolButtons(); }
  closeColorPicker();
  if(cpTarget === 'pen') openPenPanel();
  else if(cpTarget === 'highlighter') openHighlighterPanel();
  else if(cpTarget === 'tab') openPositTabPanel();
  else openPositSquarePanel();
}
function initColorPicker(){
  const cv = document.getElementById('cpSquare');
  let cpDragging = false;
  function pick(e){
    const rect = cv.getBoundingClientRect();
    let x = (e.clientX - rect.left) / rect.width;
    let y = (e.clientY - rect.top) / rect.height;
    x = Math.min(1, Math.max(0, x)); y = Math.min(1, Math.max(0, y));
    cpSat = x; cpVal = 1 - y;
    updateCpThumb();
    const rgb = hsvToRgb(cpHue, cpSat, cpVal);
    updateCpRgbFields(rgb.r, rgb.g, rgb.b);
  }
  cv.onpointerdown = e=>{ cpDragging = true; pick(e); cv.setPointerCapture(e.pointerId); };
  cv.onpointermove = e=>{ if(cpDragging) pick(e); };
  cv.onpointerup = cv.onpointercancel = ()=>{ cpDragging = false; };
  document.getElementById('cpHue').oninput = e=>{
    cpHue = parseFloat(e.target.value);
    drawColorSquare(cpHue);
    updateCpThumb();
    const rgb = hsvToRgb(cpHue, cpSat, cpVal);
    updateCpRgbFields(rgb.r, rgb.g, rgb.b);
  };
  ['cpR','cpG','cpB'].forEach(id=>{
    document.getElementById(id).oninput = ()=>{
      const r = +document.getElementById('cpR').value || 0;
      const g = +document.getElementById('cpG').value || 0;
      const b = +document.getElementById('cpB').value || 0;
      const hsv = rgbToHsv(r,g,b);
      cpHue = hsv.h; cpSat = hsv.s; cpVal = hsv.v;
      document.getElementById('cpHue').value = Math.round(cpHue);
      drawColorSquare(cpHue);
      updateCpThumb();
    };
  });
  document.getElementById('cpEyedrop').onclick = async ()=>{
    if(!window.EyeDropper){ alert('El cuentagotas no está disponible en este navegador.'); return; }
    try{
      const result = await new EyeDropper().open();
      const rgb = hexToRgb(result.sRGBHex);
      const hsv = rgbToHsv(rgb.r, rgb.g, rgb.b);
      cpHue = hsv.h; cpSat = hsv.s; cpVal = hsv.v;
      document.getElementById('cpHue').value = Math.round(cpHue);
      drawColorSquare(cpHue); updateCpThumb(); updateCpRgbFields(rgb.r, rgb.g, rgb.b);
    }catch(err){ /* user cancelled */ }
  };
  document.getElementById('penWidthSlider').oninput = e=>{
    currentPenWidth = parseFloat(e.target.value);
    updatePenPreview();
  };
  document.getElementById('penAlphaSlider').oninput = e=>{
    currentPenAlpha = parseFloat(e.target.value)/100;
    document.getElementById('penAlphaValue').textContent = e.target.value+'%';
    updatePenPreview();
  };
}

/* ---------- posit sticky notes ---------- */
function addSticky(type, x, y){
  if(!currentNote.stickies) currentNote.stickies = [];
  pushUndoSnapshot();
  const w = type==='tab' ? 74 : 130;
  const h = type==='tab' ? 26 : 130;
  const rec = {
    id: 'st'+Date.now()+Math.random().toString(36).slice(2,6), type,
    x: x - w/2, y: y - h/2, w, h,
    color: type==='tab' ? currentTabColor : currentSquareColor, text:''
  };
  currentNote.stickies.push(rec);
  renderSticky(rec);
  selectSticky(rec.id);
}
function selectSticky(id){
  selectedStickyId = id;
  document.querySelectorAll('.sticky').forEach(el=> el.classList.toggle('selected', el.dataset.stickyId === id));
}
function deselectStickies(){
  selectedStickyId = null;
  document.querySelectorAll('.sticky').forEach(el=> el.classList.remove('selected'));
}
function renderSticky(rec){
  const layer = document.getElementById('stickiesLayer');
  const el = document.createElement('div');
  el.className = 'sticky sticky-' + rec.type + (rec.id === selectedStickyId ? ' selected' : '');
  el.dataset.stickyId = rec.id;
  el.style.left = rec.x+'px'; el.style.top = rec.y+'px';
  el.style.width = rec.w+'px'; el.style.height = rec.h+'px';
  el.style.background = rec.color;
  el.innerHTML = '<button type="button" class="sticky-del">Eliminar</button>' + (rec.type==='square' ? '<div class="sticky-text" contenteditable="true"></div>' : '') + '<div class="sticky-resize"></div>';
  rec.el = el;
  if(rec.type === 'square'){
    const txt = el.querySelector('.sticky-text');
    txt.textContent = rec.text || '';
    txt.onfocus = ()=>{ selectSticky(rec.id); pushUndoSnapshot(); };
    txt.oninput = ()=> rec.text = txt.textContent;
    txt.onpointerdown = ev => ev.stopPropagation();
  }
  el.querySelector('.sticky-del').onclick = ev=>{ ev.stopPropagation(); pushUndoSnapshot(); removeSticky(rec); };

  // drag to move
  let dragging = false, startX=0, startY=0, origX=0, origY=0, moved=false;
  el.onpointerdown = ev=>{
    if(ev.target.classList.contains('sticky-text') || ev.target.classList.contains('sticky-del') || ev.target.classList.contains('sticky-resize')) return;
    ev.stopPropagation();
    if(currentTool === 'eraser'){
      pushUndoSnapshot(); removeSticky(rec);
      if(selectedStickyId === rec.id) selectedStickyId = null;
      return;
    }
    selectSticky(rec.id);
    dragging = true; moved = false; el.classList.add('dragging');
    startX = ev.clientX; startY = ev.clientY; origX = rec.x; origY = rec.y;
    el.setPointerCapture(ev.pointerId);
  };
  el.onpointermove = ev=>{
    if(!dragging) return;
    if(!moved){ pushUndoSnapshot(); moved = true; }
    rec.x = origX + (ev.clientX - startX) / sheetScale;
    rec.y = origY + (ev.clientY - startY) / sheetScale;
    el.style.left = rec.x+'px'; el.style.top = rec.y+'px';
  };
  el.onpointerup = ()=>{ dragging = false; el.classList.remove('dragging'); };
  el.onpointerleave = ()=>{ if(dragging){ dragging=false; el.classList.remove('dragging'); } };

  // resize handle (width + height)
  const resizeHandle = el.querySelector('.sticky-resize');
  let resizing = false, rStartX=0, rStartY=0, rOrigW=0, rOrigH=0;
  const minW = rec.type==='tab' ? 40 : 60, minH = rec.type==='tab' ? 18 : 60;
  resizeHandle.onpointerdown = ev=>{
    ev.stopPropagation();
    selectSticky(rec.id);
    resizing = true; rStartX = ev.clientX; rStartY = ev.clientY; rOrigW = rec.w; rOrigH = rec.h;
    pushUndoSnapshot();
    resizeHandle.setPointerCapture(ev.pointerId);
  };
  resizeHandle.onpointermove = ev=>{
    if(!resizing) return;
    rec.w = Math.max(minW, rOrigW + (ev.clientX - rStartX) / sheetScale);
    rec.h = Math.max(minH, rOrigH + (ev.clientY - rStartY) / sheetScale);
    el.style.width = rec.w+'px'; el.style.height = rec.h+'px';
  };
  resizeHandle.onpointerup = ()=>{ resizing = false; };
  resizeHandle.onpointerleave = ()=>{ if(resizing) resizing = false; };

  layer.appendChild(el);
}
function removeSticky(rec){
  currentNote.stickies = (currentNote.stickies||[]).filter(s=>s.id!==rec.id);
  if(rec.el) rec.el.remove();
}
function rebuildStickiesLayer(){
  const layer = document.getElementById('stickiesLayer');
  layer.innerHTML = '';
  (currentNote.stickies||[]).forEach(rec=> renderSticky(rec));
}

/* ---------- delete selected sticky or floating selection with Delete/Backspace ---------- */
document.addEventListener('keydown', e=>{
  if(e.key !== 'Delete' && e.key !== 'Backspace') return;
  const editorScreen = document.getElementById('screen-editor');
  if(!editorScreen || !editorScreen.classList.contains('active')) return;
  const ae = document.activeElement;
  if(ae && (ae.isContentEditable || ae.tagName === 'INPUT' || ae.tagName === 'TEXTAREA')) return;
  if(selectedStickyId){
    const rec = (currentNote.stickies||[]).find(s=>s.id===selectedStickyId);
    if(rec){ e.preventDefault(); pushUndoSnapshot(); removeSticky(rec); selectedStickyId = null; }
    return;
  }
  if(selMode === 'floating' || selMode === 'dragging'){
    e.preventDefault();
    pushUndoSnapshot();
    deleteFloatingSelection();
  }
});

/* ---------- selection / move tool ---------- */
function pointInBox(p, box){ return p.x>=box.x && p.x<=box.x+box.w && p.y>=box.y && p.y<=box.y+box.h; }
function currentSelBoxDisplay(){
  if(!selBox) return {x:0,y:0,w:0,h:0};
  const moving = (selMode==='dragging' || selMode==='floating');
  return { x: selBox.x + (moving?floatingDX:0), y: selBox.y + (moving?floatingDY:0), w: selBox.w, h: selBox.h };
}
function handleSelectDown(p){
  if(selMode === 'floating'){
    if(pointInBox(p, currentSelBoxDisplay())){
      pushUndoSnapshot();
      selMode = 'dragging';
      dragAnchor = p;
      return;
    }
    commitFloatingSelection();
    selMode = 'idle';
  }
  selMode = 'drawing';
  selStart = p;
  selBox = {x:p.x, y:p.y, w:0, h:0};
  renderSelOverlay();
}
function handleSelectMove(p){
  if(selMode === 'drawing'){
    selBox = { x: Math.min(selStart.x,p.x), y: Math.min(selStart.y,p.y), w: Math.abs(p.x-selStart.x), h: Math.abs(p.y-selStart.y) };
    renderSelOverlay();
  } else if(selMode === 'dragging'){
    floatingDX = p.x - dragAnchor.x;
    floatingDY = p.y - dragAnchor.y;
    redrawStrokes();
    liftedTextRefs.forEach(t=>{ if(t.el){ t.el.style.left=(t.x+floatingDX)+'px'; t.el.style.top=(t.y+floatingDY)+'px'; } });
    renderSelOverlay();
  }
}
function handleSelectUp(){
  if(selMode === 'drawing'){
    if(selBox.w < 8 || selBox.h < 8){ selMode='idle'; selBox=null; renderSelOverlay(); return; }
    liftSelection();
    selMode = 'floating';
  } else if(selMode === 'dragging'){
    settleFloatingSelection();
    selMode = 'floating';
  }
  renderSelOverlay();
}
// Writes the drag offset into the strokes and texts, so a second drag starts where the first one ended.
function settleFloatingSelection(){
  liftedStrokeRefs.forEach(s=>{ s.points = s.points.map(p=>({x:p.x+floatingDX, y:p.y+floatingDY})); });
  liftedTextRefs.forEach(t=>{
    t.x += floatingDX; t.y += floatingDY;
    if(t.el){ t.el.style.left=t.x+'px'; t.el.style.top=t.y+'px'; }
  });
  if(selBox){ selBox.x += floatingDX; selBox.y += floatingDY; }
  floatingDX = 0; floatingDY = 0;
}
function liftSelection(){
  const box = selBox;
  function inside(x,y){ return x>=box.x && x<=box.x+box.w && y>=box.y && y<=box.y+box.h; }
  liftedStrokeRefs = currentNote.strokes.filter(s => s.points.length && s.points.every(pt=>inside(pt.x,pt.y)));
  liftedTextRefs = (currentNote.texts||[]).filter(t => inside(t.x+10, t.y+10));
  floatingDX = 0; floatingDY = 0;
  renderSelOverlay();
}
function deleteFloatingSelection(){
  currentNote.strokes = currentNote.strokes.filter(s=> !liftedStrokeRefs.includes(s));
  liftedTextRefs.forEach(t=>{ if(t.el) t.el.remove(); });
  currentNote.texts = (currentNote.texts||[]).filter(t=> !liftedTextRefs.includes(t));
  liftedStrokeRefs = []; liftedTextRefs = [];
  floatingDX = 0; floatingDY = 0;
  selBox = null; selMode = 'idle';
  redrawStrokes();
  renderSelOverlay();
}
function commitFloatingSelection(){
  settleFloatingSelection();
  liftedStrokeRefs = []; liftedTextRefs = [];
  selBox = null; selMode = 'idle';
  redrawStrokes();
  renderSelOverlay();
}
function renderSelOverlay(){
  const ov = document.getElementById('selOverlay');
  if(!ov) return;
  ov.innerHTML = '';
  if(selMode === 'idle' || !selBox) return;
  const disp = (selMode==='drawing') ? selBox : currentSelBoxDisplay();
  const el = document.createElement('div');
  el.className = 'sel-marquee';
  el.style.left = disp.x+'px'; el.style.top = disp.y+'px'; el.style.width = disp.w+'px'; el.style.height = disp.h+'px';
  ov.appendChild(el);
  if(selMode === 'floating'){
    const del = document.createElement('button');
    del.type = 'button';
    del.className = 'sel-del-btn';
    del.textContent = 'Eliminar';
    del.style.left = (disp.x + disp.w) + 'px';
    del.style.top = disp.y + 'px';
    del.title = 'Eliminar selección';
    del.onpointerdown = ev=> ev.stopPropagation();
    del.onclick = ()=>{ pushUndoSnapshot(); deleteFloatingSelection(); };
    ov.appendChild(del);
  }
}
function renderTextBox(rec){
  const box = document.createElement('div');
  box.className = 'text-box';
  box.contentEditable = 'plaintext-only';
  if(box.contentEditable !== 'plaintext-only') box.contentEditable = 'true';
  box.style.left = rec.x + 'px'; box.style.top = rec.y + 'px'; box.textContent = rec.text;
  let edited = !rec.text;
  box.onbeforeinput = ()=>{ if(!edited){ pushUndoSnapshot(); edited = true; } };
  box.oninput = ()=>{ rec.text = box.innerText; };
  box.onblur = ()=>{ edited = false; };
  box.onpointerdown = ev=>{
    if(currentTool !== 'eraser') return;
    ev.preventDefault();
    pushUndoSnapshot();
    currentNote.texts = currentNote.texts.filter(t=>t !== rec);
    box.remove();
  };
  rec.el = box;
  document.getElementById('textLayer').appendChild(box);
  return box;
}
function addTextBox(x, y, value){
  const rec = {x, y, text:value};
  currentNote.texts.push(rec);
  renderTextBox(rec).focus();
}
function rebuildTextLayer(){
  document.getElementById('textLayer').innerHTML = '';
  (currentNote.texts||[]).forEach(renderTextBox);
}
const editorBody = document.getElementById('editorBody');
const noteToolbar = document.getElementById('noteToolbar');
const toolbarGrip = document.getElementById('toolbarGrip');
let toolbarPrefs = loadData('noteToolbar', {dock:'top', x:12, y:12});

function positionFloatingToolbar(x, y){
  const maxX = Math.max(0, editorBody.clientWidth - noteToolbar.offsetWidth);
  const maxY = Math.max(0, editorBody.clientHeight - noteToolbar.offsetHeight);
  const left = Math.max(0, Math.min(x, maxX));
  const top = Math.max(0, Math.min(y, maxY));
  noteToolbar.style.left = left + 'px';
  noteToolbar.style.top = top + 'px';
  return {x:left, y:top};
}

function applyToolbarDock(){
  const {dock, x, y} = toolbarPrefs;
  editorBody.dataset.dock = dock;
  noteToolbar.hidden = dock === 'hidden';
  toolbarGrip.hidden = dock !== 'floating';
  if(dock === 'floating') positionFloatingToolbar(x, y);
}

function changeToolbarDock(dock){
  const next = {...toolbarPrefs, dock};
  if(!storeData('noteToolbar', next)){
    document.getElementById('toolbarDock').value = toolbarPrefs.dock;
    return;
  }
  toolbarPrefs = next;
  applyToolbarDock();
  fitSheet();
  layoutDrawingCanvas();
  redrawStrokes();
}

function rememberToolbarPosition(){
  const next = {...toolbarPrefs, x:noteToolbar.offsetLeft, y:noteToolbar.offsetTop};
  if(storeData('noteToolbar', next)) toolbarPrefs = next;
}

let toolbarDrag = null;
toolbarGrip.onpointerdown = event=>{
  if(event.button !== 0 || toolbarDrag) return;
  toolbarDrag = {
    id:event.pointerId, x:event.clientX, y:event.clientY,
    left:noteToolbar.offsetLeft, top:noteToolbar.offsetTop,
  };
  toolbarGrip.setPointerCapture(event.pointerId);
};
toolbarGrip.onpointermove = event=>{
  if(!toolbarDrag || event.pointerId !== toolbarDrag.id) return;
  positionFloatingToolbar(
    toolbarDrag.left + event.clientX - toolbarDrag.x,
    toolbarDrag.top + event.clientY - toolbarDrag.y,
  );
};
toolbarGrip.onpointerup = toolbarGrip.onpointercancel = event=>{
  if(!toolbarDrag || event.pointerId !== toolbarDrag.id) return;
  toolbarDrag = null;
  rememberToolbarPosition();
};
toolbarGrip.onkeydown = event=>{
  const directions = {ArrowLeft:[-1,0], ArrowRight:[1,0], ArrowUp:[0,-1], ArrowDown:[0,1]};
  if(!Object.hasOwn(directions, event.key)) return;
  event.preventDefault();
  const [dx, dy] = directions[event.key];
  positionFloatingToolbar(noteToolbar.offsetLeft + dx * 12, noteToolbar.offsetTop + dy * 12);
  rememberToolbarPosition();
};

function openPanel(){ commitIfFloating(); closeAllToolPanels(); document.getElementById('paperPreferenceStatus').textContent = ''; buildPanel(); document.getElementById('stylePanel').classList.add('open'); }
function closePanel(){ document.getElementById('stylePanel').classList.remove('open'); }
function buildPanel(){
  document.getElementById('toolbarDock').value = toolbarPrefs.dock;
  document.getElementById('paperColorPreview').style.backgroundColor = currentNote.bg;
  document.getElementById('paperSize').value = currentNote.paperSize || 'auto';
  const orientation = document.getElementById('paperOrientation');
  orientation.value = currentNote.orientation || 'portrait';
  orientation.disabled = !currentNote.paperSize || currentNote.paperSize === 'auto';

  const tr = document.getElementById('templateRow');
  tr.replaceChildren();
  for(const [value, label] of TEMPLATES){
    const button = document.createElement('button');
    const selected = currentNote.template === value;
    button.type = 'button';
    button.className = 'template-opt' + (selected ? ' active' : '');
    button.textContent = label;
    button.setAttribute('aria-pressed', String(selected));
    button.onclick = ()=>{ currentNote.template = value; applyBackground(); buildPanel(); };
    tr.appendChild(button);
  }
}
function applyBackground(){
  const wrap = document.getElementById('canvasWrap');
  wrap.style.background = currentNote.bg;
  const {r, g, b} = hexToRgb(currentNote.bg);
  const darkPaper = (r * 299 + g * 587 + b * 114) / 1000 < 128;
  wrap.style.setProperty('--paper-ink', darkPaper ? '#fff' : 'var(--ink)');
  const patternInk = darkPaper ? '255,255,255' : '20,23,28';
  let bgImage = 'none';
  if(currentNote.template === 'lines') bgImage = 'repeating-linear-gradient(to bottom, transparent, transparent 27px, rgba(' + patternInk + ',.12) 27px, rgba(' + patternInk + ',.12) 28px)';
  if(currentNote.template === 'grid') bgImage = 'repeating-linear-gradient(to bottom, transparent, transparent 27px, rgba(' + patternInk + ',.1) 27px, rgba(' + patternInk + ',.1) 28px), repeating-linear-gradient(to right, transparent, transparent 27px, rgba(' + patternInk + ',.1) 27px, rgba(' + patternInk + ',.1) 28px)';
  if(currentNote.template === 'dots') bgImage = 'radial-gradient(rgba(' + patternInk + ',.18) 1.2px, transparent 1.6px)';
  wrap.style.backgroundImage = bgImage;
  wrap.style.backgroundSize = currentNote.template === 'dots' ? '24px 24px' : 'auto';
  redrawStrokes();
}

/* ---------- opening, saving and previewing a drawing ---------- */
function hasDrawing(note){
  return Boolean(note.strokes?.length || note.texts?.some(t=>t.text.trim()) || note.stickies?.length);
}
function openDrawing(note){
  currentNote = note;
  for(const [key, value] of Object.entries({strokes:[], texts:[], stickies:[]})) note[key] ??= value;
  if(!note.paperSize && !note.template) Object.assign(note, {...paperDefaults, bg:note.bg || paperDefaults.bg});
  note.bg ||= '#FFFFFF';
  currentTool = 'pen';
  undoStack = []; redoStack = [];
  updateUndoRedoButtons();
  selectedStickyId = null;
  goTo('editor');
  requestAnimationFrame(()=>{
    document.getElementById('noteWorkspace').scrollTo(0, 0);
    applyToolbarDock();
    applyPaperFormat(); setupCanvas(); applyBackground(); rebuildTextLayer(); rebuildStickiesLayer(); updateToolButtons();
  });
}
function isDrawing(){ return document.getElementById('screen-editor').classList.contains('active'); }
function saveDrawing(){
  if(!currentNote) return false;
  commitIfFloating();
  currentNote.texts = (currentNote.texts||[]).filter(t=>t.text.trim() || t.el === document.activeElement);
  currentNote.thumb = hasDrawing(currentNote) ? renderDrawing(currentNote, 240, 200)?.toDataURL('image/png') ?? '' : '';
  currentNote.updatedAt = Date.now();
  return storeNotes();
}
function closeDrawing(){
  document.activeElement?.blur?.();
  saveDrawing();
  closeAllToolPanels();
  goTo('notas');
  showNote(currentNote.id);
}

// Paints the whole drawing (strokes, sticky notes and text), cropped to its content.
function renderDrawing(note, maxWidth, maxHeight = Infinity){
  if(!hasDrawing(note)) return null;
  const font = '600 16px Quicksand, sans-serif';
  const measure = document.createElement('canvas').getContext('2d');
  measure.font = font;
  let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity;
  const include = (x1, y1, x2, y2)=>{
    left = Math.min(left, x1); top = Math.min(top, y1); right = Math.max(right, x2); bottom = Math.max(bottom, y2);
  };
  for(const s of note.strokes || []){
    if(s.tool === 'eraser') continue;
    const r = (s.width || 2.6) / 2;
    for(const p of s.points) include(p.x - r, p.y - r, p.x + r, p.y + r);
  }
  for(const s of note.stickies || []) include(s.x, s.y, s.x + s.w, s.y + s.h);
  const lines = t => t.text.replace(/\n$/, '').split('\n');
  for(const t of note.texts || []){
    include(t.x, t.y, t.x + 8 + Math.max(...lines(t).map(l=>measure.measureText(l).width)), t.y + 4 + lines(t).length * 22);
  }
  if(!Number.isFinite(left)) return null;
  left = Math.max(0, left - 18); top = Math.max(0, top - 18); right += 18; bottom += 18;
  const width = right - left, height = bottom - top;
  const scale = Math.min(maxWidth / width, maxHeight / height, 2);
  const out = document.createElement('canvas');
  out.width = Math.max(1, Math.round(width * scale));
  out.height = Math.max(1, Math.round(height * scale));
  const c = out.getContext('2d');
  c.fillStyle = note.bg || '#FFFFFF';
  c.fillRect(0, 0, out.width, out.height);
  const place = target => target.setTransform(scale, 0, 0, scale, -left * scale, -top * scale);
  place(c);

  const {r, g, b} = hexToRgb(note.bg || '#FFFFFF');
  const dark = (r * 299 + g * 587 + b * 114) / 1000 < 128;
  c.fillStyle = dark ? 'rgba(255,255,255,.16)' : 'rgba(67,21,42,.12)';
  if(note.template === 'lines' || note.template === 'grid'){
    for(let y = Math.floor(top / 28) * 28 + 27; y < bottom; y += 28) c.fillRect(left, y, width, 1);
  }
  if(note.template === 'grid') for(let x = Math.floor(left / 28) * 28 + 27; x < right; x += 28) c.fillRect(x, top, 1, height);
  if(note.template === 'dots'){
    for(let y = Math.floor(top / 24) * 24 + 12; y < bottom; y += 24)
      for(let x = Math.floor(left / 24) * 24 + 12; x < right; x += 24) c.fillRect(x - 1, y - 1, 2, 2);
  }

  // The eraser only clears ink, so strokes are painted on their own layer.
  const ink = document.createElement('canvas');
  ink.width = out.width; ink.height = out.height;
  const inkContext = ink.getContext('2d');
  place(inkContext);
  const editorContext = ctx;
  ctx = inkContext;
  (note.strokes || []).forEach(s=>drawStroke(s, 0, 0));
  ctx = editorContext;
  c.setTransform(1, 0, 0, 1, 0, 0);
  c.drawImage(ink, 0, 0);
  place(c);

  c.textBaseline = 'top';
  for(const s of note.stickies || []){
    c.globalAlpha = s.type === 'tab' ? .55 : 1;
    c.fillStyle = s.color;
    c.fillRect(s.x, s.y, s.w, s.h);
    c.globalAlpha = 1;
    if(!s.text) continue;
    c.fillStyle = 'rgba(20,23,28,.82)';
    c.font = '600 13px Quicksand, sans-serif';
    let line = '', y = s.y + 10;
    for(const word of s.text.split(/\s+/)){
      if(line && c.measureText(line + ' ' + word).width > s.w - 20){ c.fillText(line, s.x + 10, y); y += 17; line = word; }
      else line = line ? line + ' ' + word : word;
      if(y > s.y + s.h - 16) break;
    }
    if(y <= s.y + s.h - 16) c.fillText(line, s.x + 10, y);
  }
  c.font = font;
  c.fillStyle = dark ? '#fff' : '#43152A';
  for(const t of note.texts || []) lines(t).forEach((line, index)=>c.fillText(line, t.x + 4, t.y + 4 + index * 22));
  return out;
}

updateToolButtons();
initColorPicker();
document.addEventListener('visibilitychange', ()=>{ if(document.hidden && isDrawing()) saveDrawing(); });
document.addEventListener('keydown', event=>{
  if(!isDrawing() || !(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== 'z') return;
  if(document.activeElement?.isContentEditable || document.activeElement?.tagName === 'INPUT') return;
  event.preventDefault();
  if(event.shiftKey) doRedo(); else doUndo();
});
document.getElementById('noteWorkspace').addEventListener('scroll', ()=>{
  if(!currentNote || currentNote.paperSize !== 'continuous' || !isDrawing()) return;
  layoutDrawingCanvas();
  redrawStrokes();
});
window.addEventListener('resize', ()=>{
  if(!isDrawing()) return;
  commitIfFloating();
  applyToolbarDock();
  fitSheet();
  setupCanvas();
  redrawStrokes();
});
