import {
  forceLink,
  forceManyBody,
  forceSimulation,
  forceX,
  forceY,
  type Simulation,
  type SimulationLinkDatum,
  type SimulationNodeDatum
} from 'd3-force';

export interface SimNode extends SimulationNodeDatum {
  id: string;
}

interface SimLink extends SimulationLinkDatum<SimNode> {
  source: string | SimNode;
  target: string | SimNode;
}

export interface ForceTuning {
  center: number;
  repel: number;
  link: number;
  linkDistance: number;
}

/**
 * Barnes-Hut force layout. The simulation timer stays stopped; the view
 * steps it from requestAnimationFrame so a thousand nodes stay on one frame budget.
 */
export class GraphSimulation {
  private readonly charge = forceManyBody<SimNode>().distanceMin(10);
  private readonly links = forceLink<SimNode, SimLink>().id((node) => node.id);
  private readonly pullX = forceX<SimNode>(0);
  private readonly pullY = forceY<SimNode>(0);
  private readonly simulation: Simulation<SimNode, SimLink>;
  private readonly byId = new Map<string, SimNode>();

  constructor() {
    this.simulation = forceSimulation<SimNode, SimLink>([])
      .force('charge', this.charge)
      .force('link', this.links)
      .force('x', this.pullX)
      .force('y', this.pullY)
      .velocityDecay(0.36)
      .alphaDecay(0.018)
      .alphaMin(0.012)
      .stop();
  }

  nodes(): SimNode[] {
    return this.simulation.nodes();
  }

  alpha(): number {
    return this.simulation.alpha();
  }

  setModel(ids: readonly string[], links: ReadonlyArray<{ source: string; target: string }>, forces: ForceTuning, alpha: number): void {
    const previous = new Map(this.simulation.nodes().map((node) => [node.id, node]));
    const neighbor = neighborOf(links);
    const next = ids.map((id, index) => {
      const kept = previous.get(id);
      if (kept) {
        kept.fx = null;
        kept.fy = null;
        return kept;
      }
      return spawn(id, index, ids.length, neighbor, previous);
    });
    this.byId.clear();
    for (const node of next) this.byId.set(node.id, node);
    this.simulation.nodes(next);
    this.links.links(links.map((link) => ({ source: link.source, target: link.target })));
    this.applyForces(forces);
    this.simulation.alpha(alpha);
  }

  applyForces(forces: ForceTuning): void {
    const count = Math.max(1, this.simulation.nodes().length);
    const distance = Math.max(30, forces.linkDistance);
    this.charge
      .theta(count > 900 ? 0.96 : count > 350 ? 0.9 : 0.82)
      .distanceMax(distance * 7)
      .distanceMin(12)
      .strength(-16 - forces.repel * (count > 500 ? 70 : 190));
    this.links.distance(distance).strength(Math.max(0, forces.link));
    const pull = Math.max(0, forces.center) * 0.045;
    this.pullX.strength(pull);
    this.pullY.strength(pull);
  }

  reheat(alpha: number): void {
    if (this.simulation.alpha() < alpha) this.simulation.alpha(alpha);
  }

  tick(): boolean {
    if (this.simulation.alpha() <= this.simulation.alphaMin()) return false;
    this.simulation.tick();
    return this.simulation.alpha() > this.simulation.alphaMin();
  }

  drag(id: string, x: number, y: number): void {
    const node = this.byId.get(id);
    if (!node) return;
    node.fx = x;
    node.fy = y;
    this.reheat(0.22);
  }

  release(id: string): void {
    const node = this.byId.get(id);
    if (!node) return;
    node.fx = null;
    node.fy = null;
    node.vx = 0;
    node.vy = 0;
  }

  stop(): void {
    this.simulation.stop();
  }
}

function neighborOf(links: ReadonlyArray<{ source: string; target: string }>): Map<string, string> {
  const map = new Map<string, string>();
  for (const link of links) {
    if (!map.has(link.source)) map.set(link.source, link.target);
    if (!map.has(link.target)) map.set(link.target, link.source);
  }
  return map;
}

function spawn(id: string, index: number, count: number, neighbor: Map<string, string>, previous: Map<string, SimNode>): SimNode {
  const other = previous.get(neighbor.get(id) ?? '');
  const angle = hash(id) * Math.PI * 2;
  if (other?.x != null && other.y != null) {
    return { id, x: other.x + Math.cos(angle) * 36, y: other.y + Math.sin(angle) * 36, vx: 0, vy: 0 };
  }
  const spread = 34 * Math.sqrt(Math.max(1, count));
  const golden = Math.PI * (3 - Math.sqrt(5));
  const radius = spread * Math.sqrt((index + 0.5) / Math.max(1, count));
  return { id, x: Math.cos(index * golden) * radius, y: Math.sin(index * golden) * radius, vx: 0, vy: 0 };
}

function hash(value: string): number {
  let hash = 2166136261;
  for (let i = 0; i < value.length; i++) hash = Math.imul(hash ^ value.charCodeAt(i), 16777619);
  return (hash >>> 0) / 4294967296;
}
