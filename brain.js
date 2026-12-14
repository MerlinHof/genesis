export const RAYS = 12;
export const INPUTS = 72;
export const OUTPUTS = [
  'Thrust', 'Rotate', 'Mouth', 'Force', 'Grip', 'Bond', 'Signal A',
  'Signal B', 'Signal C', 'Red', 'Green', 'Blue', 'Reproduce',
];
export const HIDDEN = INPUTS + OUTPUTS.length;
export const clamp = (x, min = 0, max = 1) => Math.min(max, Math.max(min, x));
export const BODY = {
  size: [4, 9], muscle: [.6, 1.5], digestion: [0, 1], armor: [0, .7],
  red: [.23, 1], green: [.23, 1], blue: [.23, 1], sight: [55, 142],
  fov: [2.4, 6.28], grip: [.4, 1.6], storage: [70, 145], maturity: [200, 500],
  investment: [18, 38], plasticity: [0, .008], mutation: [.005, .25],
};
const activation = [
  Math.tanh,
  x => clamp(x, -1, 1),
  x => Math.sin(x),
  x => x / (1 + Math.abs(x)),
];
const randomWeight = rng => (rng() - .5) * 2.8;
const index = (rng, n) => Math.floor(rng() * n);
const node = rng => ({ bias: randomWeight(rng) * .28, rate: .25 + rng() * .75, fn: index(rng, 4) });
function edge(rng, count) {
  return [index(rng, INPUTS + count), INPUTS + index(rng, count), randomWeight(rng)];
}

export function founder(rng, config) {
  const body = Object.fromEntries(Object.entries(BODY).map(([name,[a,b]]) => [name, a + (b-a)*rng()]));
  body.mutation = config.mutation;
  const nodes = Array.from({length: OUTPUTS.length + config.hidden}, () => node(rng));
  const links = Array.from({length: nodes.length * 3}, () => edge(rng, nodes.length));
  return {body, nodes, links};
}

export function inherit(parent, rng) {
  const {body, nodes, links} = structuredClone(parent);
  const probability = body.mutation;
  const mutations = [];
  for (const [name, [a,b]] of Object.entries(BODY)) {
    if (rng() >= probability) continue;
    body[name] = clamp(body[name] + randomWeight(rng) * (b-a) * .1,a,b);
    mutations.push(name);
  }
  for (const n of nodes) {
    if (rng() < probability) { n.bias = clamp(n.bias + randomWeight(rng)*.25,-2,2); mutations.push('bias'); }
    if (rng() < probability * .5) { n.rate = clamp(n.rate + randomWeight(rng)*.1,.08,1); mutations.push('response time'); }
    if (rng() < probability * .16) { n.fn = index(rng,activation.length); mutations.push('activation'); }
  }
  for (const e of links) {
    if (rng() < probability) { e[2] = clamp(e[2] + randomWeight(rng)*.3,-4,4); mutations.push('weight'); }
  }
  if (nodes.length < 48 && links.length && rng() < probability) {
    const [from,to,weight] = links.splice(index(rng, links.length),1)[0];
    const id = INPUTS + nodes.length;
    nodes.push(node(rng)); links.push([from,id,1],[id,to,weight]); mutations.push('insert neuron');
  }
  if (nodes.length > OUTPUTS.length && rng() < probability * .5) {
    const id = HIDDEN + index(rng, nodes.length - OUTPUTS.length);
    nodes.splice(id - INPUTS,1);
    for (let i=links.length-1;i>=0;i--) {
      const e=links[i];
      if (e[0]===id || e[1]===id) { links.splice(i,1); continue; }
      if (e[0]>id) e[0]--;
      if (e[1]>id) e[1]--;
    }
    mutations.push('remove neuron');
  }
  if (nodes.length <= 45 && links.length < 212 && rng() < probability * .16) {
    const start = HIDDEN + index(rng, Math.max(1,nodes.length - OUTPUTS.length - 1));
    const count = Math.min(3,INPUTS + nodes.length - start);
    if (count > 0) {
      const copies = new Map();
      for (let i=0;i<count;i++) { copies.set(start+i, INPUTS + nodes.length); nodes.push({...nodes[start+i-INPUTS]}); }
      for (const [from,to,weight] of links.slice()) {
        if (copies.has(from) || copies.has(to)) links.push([copies.get(from) ?? from,copies.get(to) ?? to,weight]);
        if (links.length>=220) break;
      }
      mutations.push('duplicate circuit');
    }
  }
  if (links.length < 220 && rng() < probability * 2) { links.push(edge(rng,nodes.length)); mutations.push('add connection'); }
  if (links.length && rng() < probability) { links.splice(index(rng,links.length),1); mutations.push('remove connection'); }
  return {genome:{body,nodes,links},mutations};
}

export function think(creature) {
  const {nodes, links, body} = creature.genome;
  const activity = creature.activity;
  const sums = creature.sums;
  const memory = creature.memory;
  for (let i=0;i<nodes.length;i++) sums[i] = nodes[i].bias;
  for (let i=0;i<links.length;i++) {
    const [from,to,weight] = links[i];
    sums[to-INPUTS] += activity[from] * (weight + memory[i]);
  }
  for (let i=0;i<links.length;i++) {
    const [from,to] = links[i];
    memory[i] = clamp(memory[i] * .995 + body.plasticity * activity[from] * activity[to],-.8,.8);
  }
  for (let i=0;i<nodes.length;i++) {
    const n = nodes[i];
    activity[INPUTS+i] += (activation[n.fn](sums[i]) - activity[INPUTS+i])*n.rate;
  }
}
