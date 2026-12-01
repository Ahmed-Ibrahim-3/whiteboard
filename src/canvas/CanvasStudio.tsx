import { forwardRef, useCallback, useEffect, useRef, useState } from 'react';
import { CanvasAdapter } from './CanvasAdapter';
import { CanvasIcon } from './CanvasIcon';
import type { IconName } from './CanvasIcon';
import { defaultCanvasView } from './types';
import type { CanvasDocument, CanvasElementInfo, CanvasHandle, CanvasScene, CanvasSelection, CanvasTool, CanvasView } from './types';
import type { ResearchMetadata } from '../boards/storage';
import { CanvasResearchMarkers } from '../research/CanvasResearchMarkers';
import { CodeBlockDialog } from './CodeBlockDialog';
import type { CodeBlock } from './codeBlock';
import type { RoomSession } from '../live/RoomSession';
import { RemoteCursors } from '../live/RemoteCursors';
import './studio.css';

interface Props {
  room?: RoomSession;
  initialDocument: CanvasDocument | null;
  onChange(document: CanvasDocument): void;
  onSelectionChange(selection: CanvasSelection | null): void;
  onReady(): void;
  research: Readonly<Record<string, ResearchMetadata>>;
  selectedElementId?: string;
  onElementsChange(elements: readonly CanvasElementInfo[]): void;
  onResearchOpen(): void;
}

type Popover = 'style' | 'settings' | 'shapes' | 'tools' | 'layers' | null;
const inks = [
  ['Forest', '#304d43'], ['Graphite', '#3e4149'], ['Blue', '#426b9f'],
  ['Rose', '#b86161'], ['Ochre', '#c29437'],
] as const;
const fills = [['None', 'transparent'], ['Sage', '#dce8d5'], ['Butter', '#f5e5a7'], ['Sky', '#dae8f2'], ['Blush', '#f1d9d2']] as const;
const papers = [['Warm paper', '#f7f6f2'], ['White paper', '#ffffff'], ['Sage paper', '#edf3ec']] as const;
const shapes = [
  { tool: 'rectangle', label: 'Rectangle', key: 'R' }, { tool: 'ellipse', label: 'Ellipse', key: 'O' },
  { tool: 'diamond', label: 'Diamond', key: 'D' }, { tool: 'line', label: 'Line', key: 'L' },
] as const;
const toolGroups = [
  [{ tool: 'selection', label: 'Select', key: 'V' }, { tool: 'hand', label: 'Pan', key: 'H' }],
  [{ tool: 'pen', label: 'Pen', key: 'P' }, { tool: 'highlighter', label: 'Highlight', key: 'J' }, { tool: 'eraser', label: 'Erase', key: 'E' }],
] as const;
const extraTools = [
  { tool: 'frame', label: 'Frame', key: 'F' }, { tool: 'laser', label: 'Laser pointer', key: 'K' },
  { tool: 'fill', label: 'Fill colour', key: 'B' }, { tool: 'image', label: 'Image', key: '9' },
] as const;
const penPresets = [
  { name: 'Pencil', strokeWidth: 1, opacity: 65 },
  { name: 'Pen', strokeWidth: 2, opacity: 100 },
  { name: 'Brush', strokeWidth: 8, opacity: 100 },
];
const toolHints: Partial<Record<CanvasTool, string>> = {
  hand: 'Drag to explore your canvas',
  eraser: 'Brush over an element to erase it',
  text: 'Click to add text. Double-click existing text to edit.',
  arrow: 'Drag between elements to connect them. Backspace cancels.',
  rectangle: 'Drag to draw a rectangle.',
  ellipse: 'Drag to draw an ellipse.',
  diamond: 'Drag to draw a diamond.',
  line: 'Drag to draw a line.',
  image: 'Choose an image, then click to place it.',
  frame: 'Drag around objects to group them in a frame.',
  laser: 'Drag to point with a fading trail.',
  fill: 'Click inside a shape to fill it. Change the colour in Style.',
};
export const CanvasStudio = forwardRef<CanvasHandle, Props>(function CanvasStudio(props, forwardedRef) {
  const engine = useRef<CanvasHandle | null>(null);
  const [view, setView] = useState(defaultCanvasView);
  const [ready, setReady] = useState(false);
  const [scene, setScene] = useState<CanvasScene>({ viewport: { x: 0, y: 0, zoom: 1 }, elements: [], width: 0, height: 0, isEditing: false });
  const lastScene = useRef('');
  const lastElements = useRef('');
  const handleScene = useCallback((next: CanvasScene) => {
    const signature = JSON.stringify(next);
    if (signature !== lastScene.current) { lastScene.current = signature; setScene(next); }
    const elements = next.elements.map(({ id, type, label, canEditText }) => ({ id, type, label, canEditText }));
    const elementsSignature = JSON.stringify(elements);
    if (elementsSignature !== lastElements.current) { lastElements.current = elementsSignature; props.onElementsChange(elements); }
  }, [props.onElementsChange]);
  const [popover, setPopover] = useState<Popover>(null);
  const [confirmClear, setConfirmClear] = useState(false);
  const [codeEditor, setCodeEditor] = useState<{ initial: CodeBlock; id?: string } | null>(null);
  const trigger = useRef<HTMLButtonElement | null>(null);
  const lastView = useRef('');
  const handleView = useCallback((next: CanvasView) => {
    const signature = JSON.stringify(next);
    if (signature !== lastView.current) { lastView.current = signature; setView(next); }
  }, []);
  const handleReady = useCallback(() => { setReady(true); props.onReady(); }, [props.onReady]);
  const bindHandle = useCallback((handle: CanvasHandle | null) => {
    engine.current = handle;
    if (typeof forwardedRef === 'function') forwardedRef(handle);
    else if (forwardedRef) forwardedRef.current = handle;
  }, [forwardedRef]);

  useEffect(() => {
    if (!popover) return;
    const onPointerDown = (event: PointerEvent) => {
      if (event.target instanceof Element && !event.target.closest('[data-canvas-popover], [data-popover-trigger]')) {
        setPopover(null); setConfirmClear(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { setPopover(null); setConfirmClear(false); trigger.current?.focus(); }
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => { document.removeEventListener('pointerdown', onPointerDown); document.removeEventListener('keydown', onKeyDown); };
  }, [popover]);

  function togglePopover(next: Exclude<Popover, null>, button: HTMLButtonElement) {
    trigger.current = button;
    setConfirmClear(false);
    setPopover(current => current === next ? null : next);
  }
  function chooseTool(tool: CanvasTool) { engine.current?.setTool(tool); setPopover(null); }
  function openCodeEditor(id?: string) {
    const initial = id ? engine.current?.readCodeBlock(id) : { code: '', language: 'javascript' as const };
    if (!initial) return;
    setPopover(null);
    setCodeEditor({ initial, id });
  }
  function toolButton(tool: CanvasTool, label: string, key: string) {
    return <button key={tool} className="studio-tool" aria-label={`${label} (${key})`} title={`${label} · ${key}`}
      aria-pressed={view.tool === tool} disabled={!ready} onClick={() => chooseTool(tool)}>
      <CanvasIcon name={tool} /><span>{label}</span>
    </button>;
  }
  const shape = shapes.find(item => item.tool === view.tool) ?? shapes[0];
  const isShape = shapes.some(item => item.tool === view.tool);
  const widthOptions = view.tool === 'highlighter' ? [8, 16, 24] : [1, 2, 4, 8];
  const toolHint = toolHints[view.tool];
  const extraTool = extraTools.find(item => item.tool === view.tool);
  const selectedCode = scene.elements.find(element => element.id === props.selectedElementId && element.type === 'code block');

  return <div className="canvas-studio">
    <div className="studio-heading">
    <span className="studio-heading-title">Canvas</span>
          <div className="studio-heading-actions">
        {view.selectedCount > 0 && <span className="selection-count">{view.selectedCount} selected</span>}
        {selectedCode && <button className="studio-action" aria-label="Edit code block" onClick={() => openCodeEditor(selectedCode.id)}><CanvasIcon name="code" /><span>Edit code</span></button>}
        <button className="studio-action" aria-label="Layers" aria-expanded={popover === 'layers'} aria-controls="canvas-layers" data-popover-trigger
          disabled={!ready} onClick={event => togglePopover('layers', event.currentTarget)}><CanvasIcon name="layers" /><span>Layers</span></button>
        <button className="studio-action" aria-label="Style" aria-expanded={popover === 'style'} aria-controls="canvas-style" data-popover-trigger
          disabled={!ready} onClick={event => togglePopover('style', event.currentTarget)}><CanvasIcon name="style" /><span>Style</span></button>
        <button className="studio-action" aria-label="Canvas settings" aria-expanded={popover === 'settings'} aria-controls="canvas-settings" data-popover-trigger
          disabled={!ready} onClick={event => togglePopover('settings', event.currentTarget)}><CanvasIcon name="settings" /><span>Canvas settings</span></button>
      </div>
    </div>
    <div className="studio-surface">
      <CanvasAdapter room={props.room} ref={bindHandle} initialDocument={props.initialDocument} onChange={props.onChange}
        onSelectionChange={props.onSelectionChange} onReady={handleReady} onViewChange={handleView} onSceneChange={handleScene} />
      {props.room && <RemoteCursors room={props.room} viewport={scene.viewport} />}
      <CanvasResearchMarkers scene={scene} research={props.research} selectedId={props.selectedElementId}
        interactive={view.tool === 'selection'} onSelect={id => { engine.current?.selectElement(id); props.onResearchOpen(); }} />
      <div className="studio-toolrail" role="toolbar" aria-label="Drawing tools" aria-orientation="vertical" onKeyDown={event => {
        if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return;
        const buttons = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('button:not(:disabled)'));
        const index = buttons.indexOf(event.target as HTMLButtonElement);
        if (index < 0) return;
        event.preventDefault(); event.stopPropagation();
        const next = event.key === 'Home' ? 0 : event.key === 'End' ? buttons.length - 1
          : (index + (event.key === 'ArrowDown' ? 1 : -1) + buttons.length) % buttons.length;
        buttons[next].focus();
      }}>
        {toolGroups.map((group, index) => <div className="studio-toolgroup" key={index}>{group.map(item => toolButton(item.tool, item.label, item.key))}</div>)}
        <div className="studio-toolgroup">
          <button className="studio-tool" aria-label="Shapes" title="Shapes" aria-pressed={isShape} aria-expanded={popover === 'shapes'}
            aria-controls="canvas-shapes" disabled={!ready} data-popover-trigger onClick={event => togglePopover('shapes', event.currentTarget)}>
            <CanvasIcon name={shape.tool} /><span>Shapes</span><span className="tool-caret" aria-hidden="true">›</span>
          </button>
          {toolButton('arrow', 'Connect', 'A')}
          {toolButton('text', 'Text', 'T')}
          <button className="studio-tool note-tool" aria-label="Sticky note" title="Add a sticky note" disabled={!ready} onClick={() => { engine.current?.addTextCard(); setPopover(null); }}><CanvasIcon name="note" /><span>Note</span></button>
          <button className="studio-tool" aria-label="More tools" title="More tools" aria-pressed={!!extraTool} aria-expanded={popover === 'tools'}
            aria-controls="canvas-tools" disabled={!ready} data-popover-trigger onClick={event => togglePopover('tools', event.currentTarget)}>
            <CanvasIcon name={extraTool?.tool ?? 'more'} /><span>More</span><span className="tool-caret" aria-hidden="true">›</span>
          </button>
        </div>
      </div>
      {!view.hasElements && view.tool === 'selection' && <div className="studio-empty">
        <span className="empty-doodle" aria-hidden="true"><CanvasIcon name="pen" /><span className="doodle-dot" /></span>
        <span className="studio-kicker">A SPACE FOR POSSIBILITIES</span>
        <p>Use the toolbar to draw, add text, or create a note.</p>
        <button className="empty-note-button" disabled={!ready} onClick={() => engine.current?.addTextCard()}><CanvasIcon name="note" /> Add note</button>
      </div>}
      {toolHint && <div className="studio-bottom-hint"><span className="hint-dot" />{toolHint}</div>}
      <div className="studio-zoom" role="group" aria-label="Canvas navigation">
        <button aria-label="Zoom out" disabled={!ready || view.zoom <= 0.1} onClick={() => engine.current?.setZoom(view.zoom / 1.2)}>−</button>
        <button className="zoom-value" aria-label="Reset zoom to 100 percent" disabled={!ready} onClick={() => engine.current?.setZoom(1)}>{Math.round(view.zoom * 100)}%</button>
        <button aria-label="Zoom in" disabled={!ready || view.zoom >= 3} onClick={() => engine.current?.setZoom(view.zoom * 1.2)}>+</button>
        <span className="zoom-divider" /><button aria-label="Fit board" title="Fit board" disabled={!ready || !view.hasElements} onClick={() => engine.current?.fitToContent()}><CanvasIcon name="fit" /></button>
      </div>
      {popover === 'shapes' && <div className="studio-popover shape-popover" id="canvas-shapes" role="dialog" aria-label="Choose a shape" data-canvas-popover>
        <PopoverHeading title="Shapes" icon="rectangle" onClose={() => setPopover(null)} />
        <div className="shape-options">{shapes.map(item => <button key={item.tool} aria-pressed={view.tool === item.tool} onClick={() => chooseTool(item.tool)}><CanvasIcon name={item.tool} /><span>{item.label}</span><kbd>{item.key}</kbd></button>)}</div>
      </div>}
      {popover === 'tools' && <div className="studio-popover more-tools-popover" id="canvas-tools" role="dialog" aria-label="More drawing tools" data-canvas-popover>
        <PopoverHeading title="More tools" icon="more" onClose={() => setPopover(null)} />
        <div className="shape-options">
          {extraTools.map(item => <button key={item.tool} aria-pressed={view.tool === item.tool} onClick={() => chooseTool(item.tool)}>
            <CanvasIcon name={item.tool} /><span>{item.label}</span><kbd>{item.key}</kbd></button>)}
          <button onClick={() => openCodeEditor()}><CanvasIcon name="code" /><span>Code block</span></button>
        </div>
      </div>}
      {popover === 'layers' && <div className="studio-popover layers-popover" id="canvas-layers" role="dialog" aria-label="Layers" data-canvas-popover>
        <PopoverHeading title="Layers" icon="layers" onClose={() => setPopover(null)} />
        <div className="layer-actions" role="group" aria-label="Stacking order">
          {([{ move: 'front', label: 'Bring to front' }, { move: 'forward', label: 'Bring forward' },
            { move: 'backward', label: 'Send backward' }, { move: 'back', label: 'Send to back' }] as const).map(action =>
            <button key={action.move} disabled={!view.selectedCount} onClick={() => engine.current?.moveLayer(action.move)}>{action.label}</button>)}
        </div>
        {scene.elements.length ? <ol className="layer-list" aria-label="Layers, front to back">{[...scene.elements].reverse().map(element => <li key={element.id}>
          <button aria-pressed={props.selectedElementId === element.id} title={element.label}
            onClick={() => engine.current?.selectElement(element.id, { scrollTo: true })}>{element.label}</button>
        </li>)}</ol> : <p className="popover-description">No layers yet.</p>}
      </div>}
      {popover === 'style' && <div className="studio-popover style-popover" id="canvas-style" role="dialog" aria-label="Drawing style" data-canvas-popover>
        <PopoverHeading title="Style" icon="style" onClose={() => setPopover(null)} />
        {view.selectedCount > 0 && <p className="popover-description">{view.selectedCount} selected</p>}
        {view.tool !== 'fill' && <><fieldset className="studio-fieldset"><legend>Ink</legend><div className="swatch-row">{inks.map(([name, color]) => <button key={color} className="studio-swatch" style={{ background: color }} aria-label={`${name} ink`} title={`${name} ink`} aria-pressed={view.style.strokeColor === color} onClick={() => engine.current?.setStyle({ strokeColor: color })} />)}
          <label className="custom-color" title="Custom ink color"><span>＋</span><input type="color" aria-label="Custom ink color" value={/^#[\da-f]{6}$/i.test(view.style.strokeColor) ? view.style.strokeColor : '#304d43'} onChange={event => engine.current?.setStyle({ strokeColor: event.target.value })} /></label>
        </div></fieldset>
        {view.strokeTarget === 'freehand' && view.tool !== 'highlighter' && <fieldset className="studio-fieldset"><legend>Pen type</legend><div className="segment-control">
          {penPresets.map(({ name, ...style }) => <button key={name} aria-pressed={view.style.strokeWidth === style.strokeWidth && view.style.opacity === style.opacity}
            onClick={() => engine.current?.setStyle(style)}>{name}</button>)}
        </div></fieldset>}
        </>}
        {(view.strokeTarget === 'outline' || view.tool === 'fill') && <><fieldset className="studio-fieldset"><legend>Fill colour</legend><div className="swatch-row">{fills.map(([name, color]) => <button key={color} className={`studio-swatch ${color === 'transparent' ? 'no-fill' : ''}`} style={{ backgroundColor: color }} aria-label={`${name} fill`} title={`${name} fill`} aria-pressed={view.style.backgroundColor === color} onClick={() => engine.current?.setStyle({ backgroundColor: color })} />)}
          <label className="custom-color" title="Custom fill colour"><span>＋</span><input type="color" aria-label="Custom fill colour" value={/^#[\da-f]{6}$/i.test(view.style.backgroundColor) ? view.style.backgroundColor : '#dce8d5'} onChange={event => engine.current?.setStyle({ backgroundColor: event.target.value })} /></label>
        </div></fieldset>
        <fieldset className="studio-fieldset"><legend>Fill pattern</legend><div className="segment-control">
          {([['Solid', 'solid'], ['Hatch', 'hachure'], ['Crosshatch', 'cross-hatch']] as const).map(([label, fillStyle]) => <button key={fillStyle}
            aria-pressed={view.style.fillStyle === fillStyle} onClick={() => engine.current?.setStyle({ fillStyle })}>{label}</button>)}
        </div></fieldset></>}
        {view.tool !== 'fill' && <>
        <fieldset className="studio-fieldset"><legend>Stroke weight</legend><div className="segment-control">{widthOptions.map((width, index) => <button key={width} aria-label={`Stroke weight ${width}`} aria-pressed={view.style.strokeWidth === width} onClick={() => engine.current?.setStyle({ strokeWidth: width })}><span className="stroke-sample" style={{ height: index + 1 + (index === 2 ? 1 : 0) }} /></button>)}</div></fieldset>
        {view.strokeTarget === 'outline' && <><fieldset className="studio-fieldset"><legend>Stroke type</legend><div className="segment-control">
          {(['solid', 'dashed', 'dotted'] as const).map(strokeStyle => <button key={strokeStyle} className="stroke-type-button"
            aria-pressed={view.style.strokeStyle === strokeStyle} onClick={() => engine.current?.setStyle({ strokeStyle })}>
            <span aria-hidden="true" style={{ borderTopStyle: strokeStyle }} />{strokeStyle}</button>)}
        </div></fieldset>
        <fieldset className="studio-fieldset"><legend>Outline finish</legend><div className="segment-control">{[['Clean', 0], ['Sketch', 1], ['Loose', 2]].map(([label, roughness]) => <button key={label} aria-pressed={view.style.roughness === roughness} onClick={() => engine.current?.setStyle({ roughness: Number(roughness) })}>{label}</button>)}</div></fieldset></>}
        <label className="opacity-label" htmlFor="drawing-opacity">Opacity <span>{view.style.opacity}%</span></label>
        <input id="drawing-opacity" className="studio-range" type="range" min="10" max="100" step="5" value={view.style.opacity} onChange={event => engine.current?.setStyle({ opacity: Number(event.target.value) })} />
        </>}
      </div>}
      {popover === 'settings' && <div className="studio-popover settings-popover" id="canvas-settings" role="dialog" aria-label="Canvas settings" data-canvas-popover>
        <PopoverHeading title="Your workspace" icon="settings" onClose={() => setPopover(null)} />
        <fieldset className="studio-fieldset"><legend>Paper</legend><div className="paper-options">{papers.map(([name, color]) => <button key={color} style={{ background: color }} aria-label={name} title={name} aria-pressed={view.background.toLowerCase() === color} onClick={() => engine.current?.setCanvasOptions({ background: color })}><span aria-hidden="true">{view.background.toLowerCase() === color ? '✓' : ''}</span></button>)}</div></fieldset>
        <label className="setting-switch"><span>Show grid</span><input type="checkbox" role="switch" checked={view.grid} onChange={event => engine.current?.setCanvasOptions({ grid: event.target.checked })} /></label>
        <label className="setting-switch"><span>Snap to objects</span><input type="checkbox" role="switch" checked={view.snap} onChange={event => engine.current?.setCanvasOptions({ snap: event.target.checked })} /></label>
        <div className="settings-links">
          <button onClick={() => { engine.current?.search(); setPopover(null); }}><CanvasIcon name="search" />Search the canvas<kbd>⌘/Ctrl F</kbd></button>
          <button disabled={!view.hasElements} onClick={() => { engine.current?.exportImage(); setPopover(null); }}><CanvasIcon name="image" />Export an image<span aria-hidden="true">↗</span></button>
          <button disabled={!view.hasElements} onClick={() => engine.current?.downloadDrawing()}><CanvasIcon name="download" />Download drawing</button>
        </div>
        <p className="export-footnote">Drawing exports include the canvas. Save your board to keep its research context too.</p>
        <details className="studio-shortcuts"><summary>Keyboard shortcuts</summary><dl><div><dt>Select / Pan</dt><dd>V / H</dd></div><div><dt>Pen / Highlight</dt><dd>P / J</dd></div><div><dt>Rectangle / Arrow / Text</dt><dd>R / A / T</dd></div><div><dt>Erase</dt><dd>E</dd></div><div><dt>Undo / Redo</dt><dd>⌘/Ctrl Z / ⇧ Z</dd></div></dl></details>
        {confirmClear ? <div className="clear-confirm"><p>Clear all drawings? You can undo this.</p><div><button className="clear-action" onClick={() => { engine.current?.clear(); setConfirmClear(false); setPopover(null); }}>Clear drawings</button><button onClick={() => setConfirmClear(false)}>Keep them</button></div></div>
          : <button className="clear-action clear-trigger" disabled={!view.hasElements} onClick={() => setConfirmClear(true)}>Clear canvas…</button>}
      </div>}
    </div>
    {codeEditor && <CodeBlockDialog initial={codeEditor.initial} editing={!!codeEditor.id}
      onSave={block => engine.current?.saveCodeBlock(block, codeEditor.id) ?? false} onClose={() => setCodeEditor(null)} />}
  </div>;
});

function PopoverHeading({ title, icon, onClose }: { title: string; icon: IconName; onClose(): void }) {
  return <div className="studio-popover-heading"><span><CanvasIcon name={icon} />{title}</span><button aria-label="Close panel" onClick={onClose}><CanvasIcon name="close" /></button></div>;
}
