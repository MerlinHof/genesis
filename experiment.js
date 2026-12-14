import {readFileSync,writeFileSync} from 'node:fs';
import {World} from './world.js';

const args=Object.fromEntries(process.argv.slice(2).map(argument=>{
  const [key,...value]=argument.replace(/^--/,'').split('=');
  return [key,value.join('=')];
}));
const world=args.load ? World.restore(JSON.parse(readFileSync(args.load,'utf8'))) : new World(args);
const steps=Number(args.ticks ?? 6000);
if(!Number.isSafeInteger(steps)||steps<0) throw new Error('ticks must be a non-negative integer.');
for(let i=0;i<steps;i++) {
  world.step();
  if((i+1)%600===0) console.log(JSON.stringify(world.sample()));
}
if(args.save) writeFileSync(args.save,JSON.stringify(world.save()));
console.log(JSON.stringify({final:world.sample(),totals:world.totals}));
