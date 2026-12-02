import { newId } from '../live/id';
import { forwardRef, useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react';
import {
  CaptureUpdateAction, convertToExcalidrawElements, Excalidraw, MainMenu,
  getCommonBounds, newElementWith, sceneCoordsToViewportCoords, serializeAsJSON, WelcomeScreen,
} from '@excalidraw/excalidraw';
import type { AppState, ExcalidrawImperativeAPI, ExcalidrawInitialDataState } from '@excalidraw/excalidraw/types';
import type { BinaryFileData } from '@excalidraw/excalidraw/types';
import { defaultCanvasView } from './types';
import { cancelPendingArrow } from './cancelPendingArrow';
import { elementLabel } from './elementLabel';
import { codeLanguages, MAX_CODE_LENGTH, MAX_CODE_LINES, readCodeBlock, renderCodeBlock } from './codeBlock';
import { fillTarget } from './fillHit';
import type { CanvasDocument, CanvasHandle, CanvasScene, CanvasSelection, CanvasStyle, CanvasTool, CanvasView } from './types';
import '@excalidraw/excalidraw/index.css';
import { useSharedCanvas } from './useSharedCanvas';
import type { RoomSession } from '../live/RoomSession';
import './editor-chrome.css';

interface Props {
  room?: RoomSession;
  initialDocument: CanvasDocument | null;
  onChange(document: CanvasDocument): void;
  onSelectionChange(selection: CanvasSelection | null): void;
  onViewChange(view: CanvasView): void;
  onSceneChange(scene: CanvasScene): void;
  onReady(): void;
}

function editorStyle(style: CanvasStyle) {
  return { currentItemStrokeColor: style.strokeColor, currentItemBackgroundColor: style.backgroundColor,
    currentItemStrokeWidth: style.strokeWidth, currentItemOpacity: style.opacity, currentItemRoughness: style.roughness,
    currentItemStrokeStyle: style.strokeStyle, currentItemFillStyle: style.fillStyle };
}

const outlined = ['rectangle', 'ellipse', 'diamond', 'line', 'arrow'];
const supportedTools = ['selection', 'hand', 'eraser', ...outlined, 'text', 'image', 'frame', 'laser'];
const canHoldText = ['rectangle', 'ellipse', 'diamond', 'arrow', 'text'];

const keyboardTools: Record<string, CanvasTool> = {
  v: 'selection', h: 'hand', p: 'pen', j: 'highlighter', e: 'eraser',
  r: 'rectangle', o: 'ellipse', d: 'diamond', l: 'line', a: 'arrow', t: 'text', f: 'frame', k: 'laser', b: 'fill',
};

export const CanvasAdapter = forwardRef<CanvasHandle, Props>(function CanvasAdapter(
  { initialDocument, room, onChange, onSelectionChange, onViewChange, onSceneChange, onReady }, ref,
) {
  const [api, setApi] = useState<ExcalidrawImperativeAPI | null>(null);
  const sharing = useSharedCanvas(api, room);
  const host = useRef<HTMLDivElement>(null);
  const markerMode = useRef(false);
  const changingTool = useRef(false);
  const regularStyle = useRef({ ...defaultCanvasView.style });
  const penStyle = useRef({ ...defaultCanvasView.style });
  const bucketStyle = useRef({ ...defaultCanvasView.style, backgroundColor: '#dce8d5' });
  const markerStyle = useRef({ ...defaultCanvasView.style, strokeColor: '#e0b64d', strokeWidth: 16, opacity: 30 });
  const initialData = useMemo<ExcalidrawInitialDataState>(() => {
    const saved: ExcalidrawInitialDataState = initialDocument ? JSON.parse(initialDocument) : {};
    return { ...saved, appState: {
      ...editorStyle(defaultCanvasView.style), currentItemFontFamily: 2,
      viewBackgroundColor: defaultCanvasView.background, ...saved.appState,
    } };
  }, [initialDocument]);

  const setTool = useCallback((tool: CanvasTool) => {
    if (!api) return;
    changingTool.current = true;
    markerMode.current = tool === 'highlighter';
    const style = tool === 'fill' ? bucketStyle : tool === 'pen' ? penStyle : markerMode.current ? markerStyle : regularStyle;
    api.updateScene({ appState: {
      ...editorStyle(style.current),
      selectedElementIds: {},
    }, captureUpdate: CaptureUpdateAction.NEVER });
    if (tool === 'fill') api.setActiveTool({ type: 'custom', customType: 'fill', locked: true });
    else api.setActiveTool({ type: tool === 'pen' || tool === 'highlighter' ? 'freedraw' : tool, locked: false });
    changingTool.current = false;
  }, [api]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!api || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey || event.repeat ||
        api.getAppState().editingTextElement || api.getAppState().openDialog ||
        (event.target instanceof HTMLElement && event.target.closest('input, textarea, select, dialog, [contenteditable="true"]'))) return;
      if (event.key === 'Backspace' || event.key === 'Delete') {
        if (cancelPendingArrow(api)) {
          event.preventDefault();
          event.stopPropagation();
        }
        return;
      }
      const tool = keyboardTools[event.key.toLowerCase()];
      if (!tool) return;
      event.preventDefault();
      event.stopPropagation();
      setTool(tool);
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [api, setTool]);

  useImperativeHandle(ref, () => ({
    setTool,
    readCodeBlock(id) {
      const element = api?.getSceneElements().find(item => item.id === id);
      return element?.type === 'image' ? readCodeBlock(element.customData?.codeBlock) : null;
    },
    saveCodeBlock(block, id) {
      if (!api || !block.code.trim() || block.code.length > MAX_CODE_LENGTH || block.code.split(/\r\n|\r|\n/).length > MAX_CODE_LINES) return false;
      const elements = api.getSceneElementsIncludingDeleted();
      const existing = id ? elements.find(element => element.id === id) : undefined;
      if (id && (existing?.type !== 'image' || existing.isDeleted || existing.locked || !readCodeBlock(existing.customData?.codeBlock))) return false;

      let rendered: ReturnType<typeof renderCodeBlock>;
      try { rendered = renderCodeBlock(block); }
      catch { return false; }
      const state = api.getAppState();
      const { width, height } = rendered;
      const fileId = newId() as BinaryFileData['id'];
      const customData = { ...existing?.customData, codeBlock: block };
      const element = existing?.type === 'image'
        ? newElementWith(existing, { fileId, height: existing.width * height / width, customData })
        : convertToExcalidrawElements([{
          type: 'image', x: (state.width / 2) / state.zoom.value - state.scrollX - width / 2,
          y: (state.height / 2) / state.zoom.value - state.scrollY - Math.min(height / 2, state.height / (3 * state.zoom.value)),
          width, height, fileId, status: 'saved', customData,
        }])[0];

      api.addFiles([{ id: fileId, mimeType: 'image/png', dataURL: rendered.dataURL as BinaryFileData['dataURL'], created: Date.now() }]);
      setTool('selection');
      api.updateScene({ elements: existing ? elements.map(item => item.id === id ? element : item) : [...elements, element],
        appState: { selectedElementIds: { [element.id]: true }, selectedGroupIds: {}, editingGroupId: null },
        captureUpdate: CaptureUpdateAction.IMMEDIATELY });
      return true;
    },
    moveLayer(direction) {
      if (!api || api.getAppState().editingTextElement) return;
      const forward = direction === 'forward' || direction === 'front';
      const extreme = direction === 'front' || direction === 'back';
      const mac = /Mac|iPod|iPad|iPhone/.test(navigator.platform);
      host.current?.querySelector('.excalidraw')?.dispatchEvent(new KeyboardEvent('keydown', {
        key: forward ? ']' : '[', code: forward ? 'BracketRight' : 'BracketLeft',
        metaKey: mac, ctrlKey: !mac, altKey: extreme && mac, shiftKey: extreme,
        bubbles: true, cancelable: true,
      }));
    },
    editElementText(id) {
      if (!api || api.getAppState().editingTextElement || api.getAppState().openDialog) return;
      const element = api.getSceneElements().find(item => item.id === id);
      if (!element || element.locked || !canHoldText.includes(element.type)) return;
      setTool('selection');
      api.scrollToContent(element, { animate: false });
      const unsubscribe = api.onChange((_elements, state) => {
        unsubscribe();
        if (!state.selectedElementIds[id] || state.editingTextElement) return;
        const editor = host.current?.querySelector<HTMLElement>('.excalidraw');
        editor?.focus({ preventScroll: true });
        editor?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', bubbles: true, cancelable: true }));
      });
      api.updateScene({ appState: { selectedElementIds: { [id]: true }, selectedGroupIds: {}, editingGroupId: null },
        captureUpdate: CaptureUpdateAction.NEVER });
    },
    selectElement(id, options) {
      if (!api || api.getAppState().editingTextElement) return;
      const element = api.getSceneElements().find(item => item.id === id);
      if (!element) return;
      setTool('selection');
      api.updateScene({ appState: { selectedElementIds: { [id]: true }, selectedGroupIds: {}, editingGroupId: null },
        captureUpdate: CaptureUpdateAction.NEVER });
      if (options?.scrollTo) api.scrollToContent(element, { animate: false });
    },
    addTextCard() {
      if (!api) return;
      setTool('selection');
      const state = api.getAppState();
      const x = state.width / 2 / state.zoom.value - state.scrollX - 130;
      const y = state.height / 2 / state.zoom.value - state.scrollY - 70;
      const card = convertToExcalidrawElements([{
        type: 'rectangle', x, y, width: 260, height: 140,
        backgroundColor: '#f5e5a7', fillStyle: 'solid', strokeColor: '#9a854f',
        strokeWidth: 1, roughness: 0, roundness: { type: 3 },
        label: { text: 'Start typing here...', fontSize: 20, fontFamily: 2 },
      }]);
      api.updateScene({
        elements: [...api.getSceneElementsIncludingDeleted(), ...card],
        appState: { selectedElementIds: { [card[0].id]: true } },
        captureUpdate: CaptureUpdateAction.IMMEDIATELY,
      });
    },
    centerOnPoint(x, y) {
      if (!api) return;
      const { width, height, zoom } = api.getAppState();
      api.updateScene({ appState: { scrollX: width / (2 * zoom.value) - x, scrollY: height / (2 * zoom.value) - y },
        captureUpdate: CaptureUpdateAction.NEVER });
    },
    fitToContent() { api?.scrollToContent(undefined, { fitToContent: true, maxZoom: 1 }); },
    setStyle(patch) {
      if (!api) return;
      const state = api.getAppState();
      const bucket = state.activeTool.type === 'custom' && state.activeTool.customType === 'fill';
      const selected = new Set(Object.keys(state.selectedElementIds).filter(id => state.selectedElementIds[id]));
      const firstSelected = api.getSceneElements().find(element => selected.has(element.id) && !element.locked);
      const freehand = state.activeTool.type === 'freedraw' || firstSelected?.type === 'freedraw';
      const style = bucket ? bucketStyle : markerMode.current ? markerStyle : freehand ? penStyle : regularStyle;
      style.current = { ...style.current, ...patch };
      const restyleSelection = !!firstSelected && !bucket;
      api.updateScene({
        appState: editorStyle(style.current),
        ...(restyleSelection ? { elements: api.getSceneElementsIncludingDeleted().map(element => {
          if (element.isDeleted || element.locked) return element;
          if (element.type === 'text' && element.containerId && selected.has(element.containerId) && !selected.has(element.id)) {
            const labelPatch = {
              ...(patch.strokeColor === undefined ? {} : { strokeColor: patch.strokeColor }),
              ...(patch.opacity === undefined ? {} : { opacity: patch.opacity }),
            };
            return Object.keys(labelPatch).length ? newElementWith(element, labelPatch) : element;
          }
          if (!selected.has(element.id)) return element;
          return newElementWith(element, patch);
        }) } : {}),
        captureUpdate: restyleSelection ? CaptureUpdateAction.IMMEDIATELY : CaptureUpdateAction.NEVER,
      });
    },
    setZoom(value) {
      if (!api) return;
      const state = api.getAppState();
      const next = Math.min(3, Math.max(0.1, value)) as AppState['zoom']['value'];
      api.updateScene({ appState: {
        zoom: { value: next },
        scrollX: state.scrollX + state.width / (2 * next) - state.width / (2 * state.zoom.value),
        scrollY: state.scrollY + state.height / (2 * next) - state.height / (2 * state.zoom.value),
      }, captureUpdate: CaptureUpdateAction.NEVER });
    },
    setCanvasOptions(options) {
      if (!api) return;
      const state = api.getAppState();
      api.updateScene({ appState: {
        gridModeEnabled: options.grid ?? state.gridModeEnabled,
        objectsSnapModeEnabled: options.snap ?? state.objectsSnapModeEnabled,
        viewBackgroundColor: options.background ?? state.viewBackgroundColor,
      }, captureUpdate: CaptureUpdateAction.IMMEDIATELY });
    },
    exportImage() { api?.updateScene({ appState: { openDialog: { name: 'imageExport' } } }); },
    downloadDrawing() {
      if (!api) return;
      const blob = new Blob([serializeAsJSON(api.getSceneElements(), api.getAppState(), api.getFiles(), 'local')], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = 'research-drawing.excalidraw';
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    },
    search() { api?.toggleSidebar({ name: 'default', tab: 'search', force: true }); },
    clear() {
      if (!api) return;
      api.updateScene({ elements: api.getSceneElementsIncludingDeleted().map(element => element.isDeleted ? element : newElementWith(element, { isDeleted: true })),
        appState: { selectedElementIds: {} }, captureUpdate: CaptureUpdateAction.IMMEDIATELY });
    },
  }), [api, setTool]);

  return <div className="research-engine" ref={host} onPointerLeave={() => room?.pointer(null)}><Excalidraw
    initialData={initialData}
    excalidrawAPI={(editor) => { setApi(editor); onReady(); }}
    theme="light"
    onPointerUpdate={room ? ({ pointer }) => room.pointer(pointer) : undefined}
    onPointerDown={(tool, pointer) => {
      sharing.pointerDown();
      if (!api || tool.type !== 'custom' || tool.customType !== 'fill') return;
      const elements = api.getSceneElementsIncludingDeleted();
      const target = fillTarget(elements, pointer.origin);
      if (!target) return;
      const { backgroundColor, fillStyle } = bucketStyle.current;
      if (target.backgroundColor === backgroundColor && target.fillStyle === fillStyle) return;
      api.updateScene({ elements: elements.map(element => element.id === target.id ? newElementWith(element, { backgroundColor, fillStyle }) : element),
        captureUpdate: CaptureUpdateAction.IMMEDIATELY });
    }}
    onChange={(elements, appState, files) => {
      if (markerMode.current && !changingTool.current && appState.activeTool.type !== 'freedraw') {
        markerMode.current = false;
        api?.updateScene({ appState: editorStyle(regularStyle.current), captureUpdate: CaptureUpdateAction.NEVER });
      }
      const document = JSON.parse(serializeAsJSON(elements, {
        viewBackgroundColor: appState.viewBackgroundColor, gridSize: appState.gridSize,
        gridStep: appState.gridStep, gridModeEnabled: appState.gridModeEnabled,
      }, files, 'local'));
      document.appState.objectsSnapModeEnabled = appState.objectsSnapModeEnabled;
      if (room) sharing.changed(document, appState);
      else onChange(JSON.stringify(document));
      const selected = elements.filter(element => !element.isDeleted && appState.selectedElementIds[element.id]);
      const targets = selected.filter(element => element.type !== 'text' || !element.containerId);
      onSelectionChange(targets.length === 1 ? { id: targets[0].id, type: targets[0].type } : null);
      const first = selected.find(element => !element.locked);
      const nativeTool = appState.activeTool.type;
      const tool: CanvasTool = nativeTool === 'freedraw' ? (markerMode.current ? 'highlighter' : 'pen')
        : nativeTool === 'custom' && appState.activeTool.customType === 'fill' ? 'fill'
          : supportedTools.includes(nativeTool) ? nativeTool as CanvasTool : 'selection';
      const strokeType = first?.type ?? (tool === 'pen' || tool === 'highlighter' ? 'freedraw' : tool);
      const strokeTarget = strokeType === 'freedraw' ? 'freehand' : outlined.includes(strokeType) || (!first && tool === 'selection') ? 'outline' : 'none';
      onViewChange({
        tool, zoom: appState.zoom.value, selectedCount: targets.length,
        hasElements: elements.some(element => !element.isDeleted),
        grid: appState.gridModeEnabled, snap: appState.objectsSnapModeEnabled, background: appState.viewBackgroundColor,
        strokeTarget,
        style: first && tool !== 'fill' ? { strokeColor: first.strokeColor, backgroundColor: first.backgroundColor,
          strokeWidth: first.strokeWidth, opacity: first.opacity, roughness: first.roughness,
          strokeStyle: first.strokeStyle, fillStyle: first.fillStyle === 'zigzag' ? 'solid' : first.fillStyle }
          : { strokeColor: appState.currentItemStrokeColor, backgroundColor: appState.currentItemBackgroundColor,
            strokeWidth: appState.currentItemStrokeWidth, opacity: appState.currentItemOpacity, roughness: appState.currentItemRoughness,
            strokeStyle: appState.currentItemStrokeStyle,
            fillStyle: appState.currentItemFillStyle === 'zigzag' ? 'solid' : appState.currentItemFillStyle },
      });
      const elementMap = new Map(elements.map(element => [element.id, element]));
      onSceneChange({
        viewport: { x: appState.scrollX, y: appState.scrollY, zoom: appState.zoom.value },
        width: appState.width, height: appState.height,
        isEditing: !!appState.editingTextElement || !!appState.multiElement || !!appState.newElement || !!appState.openDialog,
        elements: elements.filter(element => !element.isDeleted && !(element.type === 'text' && element.containerId)).map(element => {
          const [left, top, right, bottom] = getCommonBounds([element], elementMap);
          const anchor = sceneCoordsToViewportCoords({ sceneX: left, sceneY: top }, appState);
          const labelId = element.boundElements?.find(bound => bound.type === 'text')?.id;
          const label = labelId ? elementMap.get(labelId) : element;
          const codeBlock = element.type === 'image' ? readCodeBlock(element.customData?.codeBlock) : null;
          const text = label?.type === 'text' && !label.isDeleted ? label.originalText || label.text
            : element.type === 'frame' ? element.name ?? '' : '';
          return { id: element.id, type: codeBlock ? 'code block' : element.type,
            label: codeBlock ? `${codeLanguages[codeBlock.language]} code block` : elementLabel(element.type, text),
            canEditText: !element.locked && canHoldText.includes(element.type),
            x: anchor.x - appState.offsetLeft, y: anchor.y - appState.offsetTop,
            width: (right - left) * appState.zoom.value, height: (bottom - top) * appState.zoom.value,
          };
        }),
      });
    }}
    UIOptions={{ canvasActions: { loadScene: false, saveToActiveFile: false, toggleTheme: false } }}
  >
    <MainMenu />
    <WelcomeScreen><></></WelcomeScreen>
  </Excalidraw></div>;
});
