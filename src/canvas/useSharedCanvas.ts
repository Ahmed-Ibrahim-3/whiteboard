import { useCallback, useEffect, useRef } from 'react';
import { CaptureUpdateAction, newElementWith, serializeAsJSON } from '@excalidraw/excalidraw';
import type { AppState, BinaryFileData, ExcalidrawImperativeAPI } from '@excalidraw/excalidraw/types';
import type { ExcalidrawElement } from '@excalidraw/excalidraw/element/types';
import type { RoomSession } from '../live/RoomSession';
import { sceneDiff, sceneFrom } from '../live/protocol';
import type { Scene } from '../live/protocol';

const editing = (s: AppState) => !!(s.editingTextElement || s.multiElement || s.newElement || s.isResizing || s.isRotating);
export function useSharedCanvas(api: ExcalidrawImperativeAPI | null, room?: RoomSession) {
  const previous = useRef<Scene | undefined>(undefined);
  const deferred = useRef(false);
  const held = useRef(false);
  const frame = useRef(0);
  const commit = useCallback((document: Scene) => {
    const before = previous.current;
    previous.current = document;
    if (room && before) {
      const patch = sceneDiff(before, document);
      if (Object.keys(patch).length) room.edit(patch);
    }
  }, [room]);
  const reconcile = useCallback(() => {
    if (!api || !room?.view || !previous.current || held.current || editing(api.getAppState())) return;
    deferred.current = false;
    const scene = room.view.scene;
    const patch = sceneDiff(previous.current, scene);
    if (!Object.keys(patch).length) return;
    previous.current = scene;
    if (patch.files) api.addFiles(Object.values(patch.files) as unknown as BinaryFileData[]);
    let elements: ExcalidrawElement[] | undefined;
    if (patch.elements) {
      const old = api.getSceneElementsIncludingDeleted();
      const byId = new Map(old.map(e => [e.id, e]));
      const changed = new Set(patch.elements.map(e => e.id));
      elements = scene.elements.map(e => (!changed.has(e.id) && byId.get(e.id)) || structuredClone(e) as unknown as ExcalidrawElement);
      const present = new Set(elements.map(e => e.id));
      for (const e of old) if (!present.has(e.id)) elements.push(e.isDeleted ? e : newElementWith(e, { isDeleted: true }));
    }
    const state = api.getAppState();
    const paper = patch.paper ? { viewBackgroundColor: state.viewBackgroundColor, gridSize: state.gridSize,
      gridStep: state.gridStep, gridModeEnabled: state.gridModeEnabled, objectsSnapModeEnabled: state.objectsSnapModeEnabled, ...patch.paper } : undefined;
    api.updateScene({ elements, appState: paper,
      captureUpdate: CaptureUpdateAction.NEVER });
  }, [api, room]);
  const schedule = useCallback(() => {
    cancelAnimationFrame(frame.current);
    frame.current = requestAnimationFrame(reconcile);
  }, [reconcile]);
  useEffect(() => {
    if (!room) return;
    deferred.current = true;
    schedule();
    const unsubscribe = room.subscribeCanvas(() => { deferred.current = true; schedule(); });
    const release = () => {
      if (!held.current) return;
      held.current = false;
      cancelAnimationFrame(frame.current);
      frame.current = requestAnimationFrame(() => {
        if (!api || held.current || editing(api.getAppState())) return;
        const state = api.getAppState();
        const scene = sceneFrom(serializeAsJSON(api.getSceneElements(), state, api.getFiles(), 'local'));
        scene.appState.objectsSnapModeEnabled = state.objectsSnapModeEnabled;
        commit(scene);
        if (deferred.current) reconcile();
      });
    };
    window.addEventListener('pointerup', release, true);
    window.addEventListener('pointercancel', release, true);
    window.addEventListener('blur', release);
    return () => {
      unsubscribe(); cancelAnimationFrame(frame.current);
      window.removeEventListener('pointerup', release, true);
      window.removeEventListener('pointercancel', release, true);
      window.removeEventListener('blur', release);
    };
  }, [api, room, schedule, commit, reconcile]);
  function changed(document: Scene, state: AppState) {
    if (!room || held.current || editing(state)) return;
    commit(document);
    if (deferred.current) schedule();
  }
  return { changed, pointerDown: () => { held.current = true; } };
}
