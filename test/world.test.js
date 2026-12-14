import test from 'node:test';
import assert from 'node:assert/strict';
import {World} from '../world.js';
import {inherit,INPUTS,OUTPUTS} from '../brain.js';

const advance=(world,ticks)=>{for(let i=0;i<ticks;i++)world.step();};

test('seeded experiments replay consistently across a JSON checkpoint',()=>{
  const config={seed:'regression',size:1024,population:32};
  const first=new World(config);
  const same=new World(config);
  advance(first,260);advance(same,260);
  assert.deepEqual(first.save(),same.save());
  const restored=World.restore(JSON.parse(JSON.stringify(first.save())));
  advance(first,260);advance(restored,260);
  assert.deepEqual(first.save(),restored.save());
});

test('offspring inherit mutated DNA and receive energy and biomass from a parent',()=>{
  const world=new World({population:1,size:1024});
  const parent=world.creatures[0], body=parent.genome.body;
  world.tick=500;
  parent.e=body.storage;
  parent.activity[INPUTS+12]=1;
  world.objects=new Map();
  world.interact(parent);
  const [args]=world.spawns;
  assert.ok(args);
  const offspring=world.spawn(...args);
  assert.equal(offspring.e,body.investment);
  assert.equal(parent.e+offspring.e,body.storage);
  assert.ok(Math.abs(parent.mass+offspring.mass-body.size*2.7)<1e-10);
  assert.equal(world.archive[offspring.id].parent,parent.id);
  assert.equal(world.archive[parent.id].children[0],offspring.id);
  assert.equal(offspring.generation,1);
});

test('extinction is permanent and the world keeps advancing',()=>{
  const world=new World({seed:'extinction',population:1,size:1024});
  const id=world.creatures[0].id;
  world.creatures[0].e=0;
  advance(world,120);
  assert.equal(world.creatures.length,0);
  assert.equal(world.totals.deaths,1);
  assert.equal(world.archive[id].died,1);
  assert.equal(world.tick,120);
  assert.ok(world.matter.length>0);
});

test('topology mutations maintain valid synapse references',()=>{
  const world=new World({seed:'topology',population:1,hidden:8,mutation:.25});
  let genome=world.creatures[0].genome;
  let changed=false;
  for(let i=0;i<200;i++){
    const child=inherit(genome,world.random);
    changed ||= child.genome.nodes.length!==genome.nodes.length;
    genome=child.genome;
    assert.ok(genome.nodes.length>=OUTPUTS.length);
    for(const [from,to] of genome.links){
      assert.ok(from>=0&&from<INPUTS+genome.nodes.length);
      assert.ok(to>=INPUTS&&to<INPUTS+genome.nodes.length);
    }
  }
  assert.ok(changed);
});

test('archipelago starts on four separate islands with passable water between them',()=>{
  const world=new World({terrain:'archipelago',population:40});
  assert.equal(world.size,4096);
  assert.equal(world.config.food,.35);
  const islandCounts=[0,0,0,0,0];
  for(const a of world.creatures) islandCounts[world.cell(a.x,a.y).island]++;
  assert.deepEqual(islandCounts,[0,10,10,10,10]);
  assert.ok(world.plants.every(p=>world.cell(p.x,p.y).island));
  assert.equal(world.cell(world.size*.5,world.size*.25).island,0);
  const organism=world.creatures[0];
  organism.x=world.size*.40; organism.y=world.size*.25; organism.angle=0;
  organism.e=organism.genome.body.storage;
  organism.activity[INPUTS]=1;
  let enteredWater=false;
  for(let i=0;i<2000&&world.cell(organism.x,organism.y).island!==2;i++){
    world.move(organism);
    enteredWater ||= world.cell(organism.x,organism.y).island===0;
  }
  assert.ok(enteredWater);
  assert.equal(world.cell(organism.x,organism.y).island,2);
  assert.ok(organism.e>0);
  assert.equal(World.restore(JSON.parse(JSON.stringify(world.save()))).config.terrain,'archipelago');
});
