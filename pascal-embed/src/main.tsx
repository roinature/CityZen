import { loadPlugin } from '@pascal-app/core';
import { Editor, ItemsPanel, type SceneGraph, type SidebarTab } from '@pascal-app/editor';
import { Hammer, Layers, Package, Palette, Settings } from 'lucide-react';
import type { ComponentType } from 'react';
import { BuildTab } from './pascal-app/components/build-tab';
import { PaintPanel } from './pascal-app/components/paint-panel';
import { registerBundledLocales } from '@pascal-app/editor/locales';
import { builtinPlugin } from '@pascal-app/nodes';
import { StrictMode, useCallback, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { getLocalScene, type LocalPascalScene, saveLocalScene } from '../../client/src/desktop/pascalLocalStore';
import { installAgentBridge } from './agent-bridge';
import './styles.css';

const projectId = new URLSearchParams(location.search).get('project');

const tabIcon = (file: string) => <img alt="" className="h-8 w-8 object-contain" src={`./icons/${file}`} />;

/** The same sidebar as Pascal's own app; 'site' and 'settings' are drawn by the editor itself. */
const SIDEBAR_TABS: (SidebarTab & { component: ComponentType })[] = [
  { id: 'site', label: 'Scene', component: () => null, mobileDefaultSnap: 0.5, mobileIcon: <Layers className="h-5 w-5" />, icon: tabIcon('scene.webp') },
  { id: 'build', label: 'Build', component: BuildTab, mobileDefaultSnap: 0.5, mobileIcon: <Hammer className="h-5 w-5" />, icon: tabIcon('build.webp') },
  { id: 'paint', label: 'Paint', component: PaintPanel, mobileDefaultSnap: 0.5, mobileIcon: <Palette className="h-5 w-5" />, icon: tabIcon('paint.webp') },
  {
    id: 'items', label: 'Items', mobileDefaultSnap: 0.5, mobileIcon: <Package className="h-5 w-5" />, icon: tabIcon('couch.webp'),
    component: () => <ItemsPanel showSourceFilter={false} showTagFilters={false} />,
  },
  { id: 'settings', label: 'Settings', component: () => null, mobileDefaultSnap: 0.5, mobileIcon: <Settings className="h-5 w-5" />, icon: tabIcon('settings.webp') },
];

function nodeCount(graph: { nodes?: Record<string, unknown> } | null | undefined): number {
  return graph?.nodes ? Object.keys(graph.nodes).length : 0;
}

function BuildingEditor({ id, initial }: { id: string; initial: LocalPascalScene }) {
  const savedNodes = useRef(nodeCount(initial.graph));
  const [error, setError] = useState<string | null>(null);

  const handleLoad = useCallback(async () => initial.graph as unknown as SceneGraph, [initial]);

  const handleSave = useCallback(async (scene: SceneGraph) => {
    const graph = scene as unknown as LocalPascalScene['graph'];
    // An empty save means the editor had not loaded yet, not that every wall was deleted.
    if (nodeCount(graph) === 0 && savedNodes.current > 0) return;
    try {
      await saveLocalScene(id, graph);
      savedNodes.current = nodeCount(graph);
      setError(null);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Saving failed');
    }
  }, [id]);

  return (
    <div className="dark relative h-full w-full">
      {error && (
        <div className="pointer-events-auto absolute top-14 left-1/2 z-50 -translate-x-1/2 rounded-lg border border-destructive/50 bg-background px-4 py-2 text-destructive text-xs">
          {error}
        </div>
      )}
      <Editor
        layoutVersion="v2"
        projectId="cityzen"
        projectName={initial.name}
        onLoad={handleLoad}
        onSave={handleSave}
        sidebarTabs={SIDEBAR_TABS}
      />
    </div>
  );
}

function Message({ text }: { text: string }) {
  return <p style={{ color: '#ccc', font: '14px system-ui', padding: 24 }}>{text}</p>;
}

async function start(): Promise<void> {
  const root = createRoot(document.getElementById('root')!);
  if (!projectId) {
    root.render(<Message text="Open this editor from a building in CityZen." />);
    return;
  }
  registerBundledLocales();
  const [scene] = await Promise.all([getLocalScene(projectId), loadPlugin(builtinPlugin)]);
  if (!scene) {
    root.render(<Message text="This building's design was not found in this browser." />);
    return;
  }
  installAgentBridge();
  root.render(
    <StrictMode>
      <BuildingEditor id={projectId} initial={scene} />
    </StrictMode>,
  );
}

void start();
