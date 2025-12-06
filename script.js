/* =========================
   CONSTANTS / SETUP
   ========================= */
const canvas = document.getElementById("carCanvas");
const ctx = canvas.getContext("2d");
canvas.width = 420;
resizeCanvas();
window.addEventListener("resize", resizeCanvas);
function resizeCanvas(){ canvas.height = Math.max(600, Math.floor(window.innerHeight * 0.9)); }

/* UI Elements */
const btnStart = document.getElementById("btnStart");
const btnPause = document.getElementById("btnPause");
const btnNextGen = document.getElementById("btnNextGen");
const popRange = document.getElementById("popRange");
const popVal = document.getElementById("popVal");
const mutRange = document.getElementById("mutRange");
const mutVal = document.getElementById("mutVal");
const saveBtn = document.getElementById("save");
const loadBtn = document.getElementById("load");
const resetSavedBtn = document.getElementById("resetSaved");
const simSpeed = document.getElementById("simSpeed");
const addPlayerBtn = document.getElementById("addPlayer");
const removePlayerBtn = document.getElementById("removePlayer");
const generationDisplay = document.getElementById("generation");
const aliveDisplay = document.getElementById("alive");
const popDisplay = document.getElementById("pop");
const bestDistDisplay = document.getElementById("bestDist");
const playerScoreDisplay = document.getElementById("playerScore");

popRange.addEventListener("input", ()=>{ popVal.textContent = popRange.value; });
mutRange.addEventListener("input", ()=>{ mutVal.textContent = Number(mutRange.value).toFixed(2); });

/* Road */
class Road {
  constructor(x, width, laneCount=3){
    this.x = x; this.width = width; this.laneCount = laneCount;
    this.left = x - width/2; this.right = x + width/2;
    const infinity = 1000000;
    this.top = -infinity; this.bottom = infinity;
    const topLeft = {x:this.left,y:this.top}, topRight={x:this.right,y:this.top}, bottomLeft={x:this.left,y:this.bottom}, bottomRight={x:this.right,y:this.bottom};
    this.borders = [[topLeft,bottomLeft],[topRight,bottomRight]];
  }
  getLaneCenter(laneIndex){
    const laneWidth = this.width/this.laneCount;
    const index = Math.min(laneIndex, this.laneCount-1);
    return this.left + laneWidth/2 + index*laneWidth;
  }
  draw(ctx){
    ctx.lineWidth = 5;
    ctx.strokeStyle = "white";
    for(let i=1;i<this.laneCount;i++){
      const x = lerp(this.left,this.right,i/this.laneCount);
      ctx.setLineDash([20,20]);
      ctx.beginPath();
      ctx.moveTo(x,this.top);
      ctx.lineTo(x,this.bottom);
      ctx.stroke();
    }
    ctx.setLineDash([]);
    this.borders.forEach(border=>{
      ctx.beginPath();
      ctx.moveTo(border[0].x,border[0].y);
      ctx.lineTo(border[1].x,border[1].y);
      ctx.stroke();
    });
  }
}

/* Controls: AI, Keys, or Player */
class Controls {
  constructor(type){
    this.forward = false; 
    this.left = false; 
    this.right = false; 
    this.reverse = false;
    this.type = type;
    if(type==="KEYS") this.addKeyboardListeners();
    if(type==="PLAYER") this.addPlayerKeyboardListeners();
  }
  
  addKeyboardListeners(){
    // For traffic cars (simple up/down movement)
    // No keyboard listeners needed for traffic
  }
  
  addPlayerKeyboardListeners(){
    document.addEventListener('keydown', (e) => this.handleKeyDown(e));
    document.addEventListener('keyup', (e) => this.handleKeyUp(e));
  }
  
  handleKeyDown(e){
    switch(e.key.toLowerCase()){
      case 'arrowup': case 'w': this.forward = true; break;
      case 'arrowdown': case 's': this.reverse = true; break;
      case 'arrowleft': case 'a': this.left = true; break;
      case 'arrowright': case 'd': this.right = true; break;
    }
  }
  
  handleKeyUp(e){
    switch(e.key.toLowerCase()){
      case 'arrowup': case 'w': this.forward = false; break;
      case 'arrowdown': case 's': this.reverse = false; break;
      case 'arrowleft': case 'a': this.left = false; break;
      case 'arrowright': case 'd': this.right = false; break;
    }
  }
}

/* Car class (public helper methods) */
class Car {
  constructor(x,y,width=30,height=50, controlType="AI", maxSpeed=3, color="#1e90ff"){
    this.x = x; this.y = y; this.width = width; this.height = height;
    this.speed = 0; this.acceleration = 0.2; this.maxSpeed = maxSpeed; this.friction = 0.05; this.angle = 0; this.damaged = false;
    this.controls = new Controls(controlType);
    this.sensor = new Sensor(this);
    this.color = color;
    this.polygon = null;
    this.brain = null;
    this.distance = 0;
    this.fitness = 0;
    this.controlType = controlType;
  }

  update(roadBorders, traffic){
    if(!this.damaged){
      this.move();
      this.polygon = this.createPolygon();
      this.damaged = this.assessDamage(roadBorders, traffic);
      if(this.controlType === "AI"){
        this.sensor.update(roadBorders, traffic);
        if(this.brain){
          const inputs = this.sensor.readings.map(r => r===null ? 0 : 1 - r.offset);
          const outputs = NeuralNetwork.feedForward(inputs, this.brain);
          this.controls.left = outputs[0] > 0.5;
          this.controls.right = outputs[1] > 0.5;
          this.controls.forward = outputs[2] > 0.5;
          this.controls.reverse = outputs[3] > 0.5;
        }
      }
      this.distance = -this.y;
    } else {
      this.speed = 0;
    }
  }

  assessDamage(roadBorders, traffic){
    // check collision with road borders (segments)
    for(let i=0;i<roadBorders.length;i++){
      const border = roadBorders[i];
      for(let j=0;j<this.polygon.length;j++){
        const k = (j+1)%this.polygon.length;
        const inter = getIntersection(this.polygon[j], this.polygon[k], border[0], border[1]);
        if(inter) return true;
      }
    }
    // check with traffic polygons
    for(let i=0;i<traffic.length;i++){
      if(polysIntersect(this.polygon, traffic[i].polygon)) return true;
    }
    // check with other AI cars
    for(let i=0;i<population.length;i++){
      if(population[i] !== this && population[i].polygon && !population[i].damaged){
        if(polysIntersect(this.polygon, population[i].polygon)) return true;
      }
    }
    return false;
  }

  createPolygon(){
    const points = [];
    const rad = Math.hypot(this.width, this.height)/2;
    const alpha = Math.atan2(this.width, this.height);
    points.push({x: this.x - Math.sin(this.angle - alpha) * rad, y: this.y - Math.cos(this.angle - alpha) * rad});
    points.push({x: this.x - Math.sin(this.angle + alpha) * rad, y: this.y - Math.cos(this.angle + alpha) * rad});
    points.push({x: this.x - Math.sin(Math.PI + this.angle - alpha) * rad, y: this.y - Math.cos(Math.PI + this.angle - alpha) * rad});
    points.push({x: this.x - Math.sin(Math.PI + this.angle + alpha) * rad, y: this.y - Math.cos(Math.PI + this.angle + alpha) * rad});
    return points;
  }

  move(){
    if(this.controls.forward) this.speed += this.acceleration;
    if(this.controls.reverse) this.speed -= this.acceleration;
    if(this.speed > this.maxSpeed) this.speed = this.maxSpeed;
    if(this.speed < -this.maxSpeed/2) this.speed = -this.maxSpeed/2;
    if(this.speed > 0) this.speed -= this.friction;
    if(this.speed < 0) this.speed += this.friction;
    if(Math.abs(this.speed) < this.friction) this.speed = 0;

    if(this.speed !== 0){
      const flip = this.speed > 0 ? 1 : -1;
      if(this.controls.left) this.angle += 0.03 * flip;
      if(this.controls.right) this.angle -= 0.03 * flip;
    }

    this.x -= Math.sin(this.angle) * this.speed;
    this.y -= Math.cos(this.angle) * this.speed;
  }

  draw(ctx, drawSensor=true){
    ctx.fillStyle = this.damaged ? "gray" : this.color;
    if(this.polygon){
      ctx.beginPath();
      ctx.moveTo(this.polygon[0].x, this.polygon[0].y);
      for(let i=1;i<this.polygon.length;i++) ctx.lineTo(this.polygon[i].x,this.polygon[i].y);
      ctx.fill();
    } else {
      ctx.fillRect(this.x - this.width/2, this.y - this.height/2, this.width, this.height);
    }
    if(this.sensor && drawSensor && this.controlType === "AI") this.sensor.draw(ctx);
    
    // Draw player indicator
    if(this.controlType === "PLAYER" && !this.damaged){
      ctx.strokeStyle = "#00ff00";
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(this.x, this.y, 25, 0, Math.PI * 2);
      ctx.stroke();
      
      // Draw control status
      ctx.fillStyle = "white";
      ctx.font = "12px Arial";
      ctx.textAlign = "center";
      ctx.fillText("PLAYER", this.x, this.y - 40);
    }
  }
}

/* Sensor: casts rays and captures intersection with borders & other cars */
class Sensor {
  constructor(car){
    this.car = car;
    this.rayCount = 7;
    this.rayLength = 170;
    this.raySpread = Math.PI * 0.75;
    this.rays = [];
    this.readings = [];
  }

  update(roadBorders, traffic){
    this.castRays();
    this.readings = [];
    for(let i=0;i<this.rays.length;i++){
      this.readings.push(this.getReading(this.rays[i], roadBorders, traffic));
    }
  }

  castRays(){
    this.rays = [];
    for(let i=0;i<this.rayCount;i++){
      const t = this.rayCount === 1 ? 0.5 : i / (this.rayCount - 1);
      const rayAngle = lerp(this.raySpread/2, -this.raySpread/2, t) + this.car.angle;
      const start = {x: this.car.x, y: this.car.y};
      const end = {
        x: this.car.x - Math.sin(rayAngle) * this.rayLength,
        y: this.car.y - Math.cos(rayAngle) * this.rayLength
      };
      this.rays.push([start,end]);
    }
  }

  getReading(ray, roadBorders, traffic){
    const touches = [];
    for(let i=0;i<roadBorders.length;i++){
      const t = getIntersection(ray[0], ray[1], roadBorders[i][0], roadBorders[i][1]);
      if(t) touches.push(t);
    }
    for(let i=0;i<traffic.length;i++){
      const poly = traffic[i].polygon;
      for(let j=0;j<poly.length;j++){
        const p1 = poly[j], p2 = poly[(j+1)%poly.length];
        const t = getIntersection(ray[0], ray[1], p1, p2);
        if(t) touches.push(t);
      }
    }
    if(touches.length === 0) return null;
    const offsets = touches.map(t => t.offset);
    const minOffset = Math.min(...offsets);
    return touches.find(t => t.offset === minOffset);
  }

  draw(ctx){
    for(let i=0;i<this.rayCount;i++){
      let end = this.rays[i][1];
      if(this.readings[i]) end = this.readings[i];
      ctx.beginPath();
      ctx.lineWidth = 2;
      ctx.strokeStyle = this.readings[i] ? "yellow" : "rgba(255,255,0,0.25)";
      ctx.moveTo(this.rays[i][0].x, this.rays[i][0].y);
      ctx.lineTo(end.x, end.y);
      ctx.stroke();
      ctx.beginPath();
      ctx.lineWidth = 2;
      ctx.strokeStyle = "red";
      ctx.moveTo(end.x, end.y);
      ctx.lineTo(this.rays[i][1].x, this.rays[i][1].y);
      ctx.stroke();
    }
  }
}

/* UTILS: intersection, lerp, poly collision */
function getIntersection(A, B, C, D){
  const tTop = (D.x - C.x) * (A.y - C.y) - (D.y - C.y) * (A.x - C.x);
  const uTop = (C.y - A.y) * (A.x - B.x) - (C.x - A.x) * (A.y - B.y);
  const bottom = (D.y - C.y) * (B.x - A.x) - (D.x - C.x) * (B.y - A.y);
  if(bottom !== 0){
    const t = tTop / bottom;
    const u = uTop / bottom;
    if(t >= 0 && t <= 1 && u >= 0 && u <= 1){
      return {
        x: lerp(A.x,B.x,t),
        y: lerp(A.y,B.y,t),
        offset: t
      };
    }
  }
  return null;
}
function lerp(A,B,t){ return A + (B - A) * t; }

function polysIntersect(poly1, poly2){
  const polygons = [poly1, poly2];
  for(let k=0;k<polygons.length;k++){
    const polygon = polygons[k];
    for(let i=0;i<polygon.length;i++){
      const j = (i+1)%polygon.length;
      const A = polygon[i];
      const B = polygon[j];
      const normal = {x: B.y - A.y, y: A.x - B.x};
      let minA = null, maxA = null;
      for(let p=0;p<poly1.length;p++){
        const projected = normal.x * poly1[p].x + normal.y * poly1[p].y;
        if(minA === null || projected < minA) minA = projected;
        if(maxA === null || projected > maxA) maxA = projected;
      }
      let minB = null, maxB = null;
      for(let p=0;p<poly2.length;p++){
        const projected = normal.x * poly2[p].x + normal.y * poly2[p].y;
        if(minB === null || projected < minB) minB = projected;
        if(maxB === null || projected > maxB) maxB = projected;
      }
      if(maxA < minB || maxB < minA) return false;
    }
  }
  return true;
}

/* NeuralNetwork: simple feedforward with weights & biases */
class NeuralNetwork {
  static create(layers){
    const network = {layers: layers, biases: [], weights: []};
    for(let i=1;i<layers.length;i++){
      network.biases.push(new Array(layers[i]).fill(0).map(()=>randn()));
      network.weights.push(new Array(layers[i]).fill(0).map(()=> new Array(layers[i-1]).fill(0).map(()=>randn())));
    }
    return network;
  }

  static feedForward(inputs, network){
    let activations = inputs.slice();
    for(let l=0;l<network.weights.length;l++){
      const next = [];
      for(let i=0;i<network.weights[l].length;i++){
        let sum = network.biases[l][i];
        for(let j=0;j<network.weights[l][i].length;j++){
          sum += network.weights[l][i][j] * activations[j];
        }
        next.push(sigmoid(sum));
      }
      activations = next;
    }
    return activations;
  }

  static mutate(network, rate){
    const copy = deepCopy(network);
    for(let b=0;b<copy.biases.length;b++){
      for(let i=0;i<copy.biases[b].length;i++){
        if(Math.random() < rate) copy.biases[b][i] += randn()*0.5;
      }
    }
    for(let w=0;w<copy.weights.length;w++){
      for(let i=0;i<copy.weights[w].length;i++){
        for(let j=0;j<copy.weights[w][i].length;j++){
          if(Math.random() < rate) copy.weights[w][i][j] += randn()*0.5;
        }
      }
    }
    return copy;
  }

  static crossover(parentA, parentB){
    const child = deepCopy(parentA);
    for(let l=0;l<child.biases.length;l++){
      for(let i=0;i<child.biases[l].length;i++){
        if(Math.random() > 0.5) child.biases[l][i] = parentB.biases[l][i];
      }
    }
    for(let l=0;l<child.weights.length;l++){
      for(let i=0;i<child.weights[l].length;i++){
        for(let j=0;j<child.weights[l][i].length;j++){
          if(Math.random() > 0.5) child.weights[l][i][j] = parentB.weights[l][i][j];
        }
      }
    }
    return child;
  }
}

/* Helper random / copy / activation */
function randn(){ return (Math.random() * 2 - 1); }
function sigmoid(x){ return 1/(1+Math.exp(-x)); }
function deepCopy(obj){ return JSON.parse(JSON.stringify(obj)); }

/* Traffic generation */
function createTraffic(road, count=6){
  const arr = [];
  for(let i=0;i<count;i++){
    const lane = Math.floor(Math.random()*road.laneCount);
    const x = road.getLaneCenter(lane);
    const y = -i * 220 - 100 - Math.random()*120;
    const car = new Car(x,y,30,50,"KEYS", 2.2, "#b22222");
    car.speed = 1 + Math.random()*1.2;
    car.update = function(roadBorders,traffic){
      this.y += this.speed;
      this.polygon = this.createPolygon();
      if(this.y > cameraY + canvas.height + 200) this.y = cameraY - 1200 - Math.random()*400;
    }.bind(car);
    arr.push(car);
  }
  return arr;
}

/* ============================
   SIMULATION & GENETIC ALGORITHM
   ============================ */

let road = new Road(canvas.width / 2, canvas.width * 0.9, 3);
let population = [];
let traffic = createTraffic(road, 8);
let generation = 0;
let animationId = null;
let running = false;
let cameraY = 0;
let playerCar = null;
let simStepPerFrame = Number(simSpeed.value) || 1;
simSpeed.addEventListener("input", ()=>{ simStepPerFrame = Number(simSpeed.value); });

function initPopulation(n){
  population = [];
  const lane = 1;
  for(let i=0;i<n;i++){
    const x = road.getLaneCenter(lane) + (Math.random()*40 - 20);
    const y = 1000 + Math.random()*20;
    const car = new Car(x,y,30,50,"AI",3.2, i===0 ? "#00ff88" : "#1e90ff");
    const brain = NeuralNetwork.create([7,10,4]);
    if(i === 0 && localStorage.getItem("bestBrain")){
      car.brain = JSON.parse(localStorage.getItem("bestBrain"));
    } else {
      car.brain = brain;
    }
    population.push(car);
  }
}

function addPlayerCar(){
  if(playerCar && !playerCar.damaged) return; // Player car already exists
  
  const lane = 1;
  const x = road.getLaneCenter(lane);
  const y = 1000;
  playerCar = new Car(x, y, 30, 50, "PLAYER", 3.5, "#ff00ff");
  playerCar.acceleration = 0.3; // Slightly faster acceleration for player
  playerCar.maxSpeed = 4; // Slightly higher max speed for player
  playerScoreDisplay.textContent = "0";
  
  console.log("Player car added! Use WASD or Arrow keys to control.");
}

function removePlayerCar(){
  playerCar = null;
  console.log("Player car removed.");
}

function evaluateFitness(){
  population.forEach(c=> c.fitness = c.damaged ? c.distance * 0.5 : c.distance);
}

function nextGeneration(){
  generation++;
  generationDisplay.textContent = generation;
  population.sort((a,b)=> b.fitness - a.fitness);
  const best = population[0];
  const newPop = [];
  for(let i=0;i<population.length;i++){
    const x = road.getLaneCenter(1) + (Math.random()*40 - 20);
    const y = 1000 + Math.random()*20;
    const child = new Car(x,y,30,50,"AI",3.2, "#1e90ff");
    const partner = population[Math.floor(Math.random() * Math.max(1, Math.floor(population.length/2)))].brain;
    const childBrain = NeuralNetwork.crossover(best.brain, partner);
    const mutationRate = Number(mutRange.value);
    child.brain = NeuralNetwork.mutate(childBrain, mutationRate);
    newPop.push(child);
  }
  population = newPop;
  traffic = createTraffic(road, 8);
}

/* Save / Load best brain */
saveBtn.addEventListener("click", ()=>{
  population.sort((a,b)=> b.fitness - a.fitness);
  const best = population[0];
  if(best && best.brain) localStorage.setItem("bestBrain", JSON.stringify(best.brain));
  alert("Best brain saved to localStorage");
});
loadBtn.addEventListener("click", ()=>{
  if(localStorage.getItem("bestBrain")){
    const saved = JSON.parse(localStorage.getItem("bestBrain"));
    const n = Number(popRange.value);
    initPopulation(n);
    population.forEach((c,i)=>{
      if(i === 0) c.brain = saved;
      else c.brain = NeuralNetwork.mutate(saved, Number(mutRange.value));
    });
    alert("Loaded best brain into population (cloned and mutated).");
  } else alert("No saved brain in localStorage.");
});
resetSavedBtn.addEventListener("click", ()=>{ localStorage.removeItem("bestBrain"); alert("Saved brain cleared."); });

/* Player car controls */
addPlayerBtn.addEventListener("click", addPlayerCar);
removePlayerBtn.addEventListener("click", removePlayerCar);

/* Simulation controls */
btnStart.addEventListener("click", ()=>{
  const n = Number(popRange.value);
  initPopulation(n);
  startSimulation();
  btnStart.disabled = true; btnPause.disabled = false;
});
btnPause.addEventListener("click", ()=>{
  pauseSimulation();
  btnStart.disabled = false; btnPause.disabled = true;
});
btnNextGen.addEventListener("click", ()=>{
  evaluateFitness();
  nextGeneration();
});
popRange.addEventListener("change", ()=>{ popDisplay.textContent = popRange.value; });

/* main animation loop */
function startSimulation(){ running = true; simStepPerFrame = Number(simSpeed.value); loop(); }
function pauseSimulation(){ running = false; if(animationId) cancelAnimationFrame(animationId); animationId = null; }

function loop(){
  for(let step=0; step<simStepPerFrame; step++){
    // Update traffic
    traffic.forEach(t => t.update(road.borders, traffic));
    
    // Update AI population
    population.forEach(c => c.update(road.borders, traffic));
    
    // Update player car if exists
    if(playerCar && !playerCar.damaged){
      playerCar.update(road.borders, traffic);
      playerScoreDisplay.textContent = Math.round(-playerCar.y);
    }
    
    // Update camera position
    let targetY = cameraY;
    if(playerCar && !playerCar.damaged){
      targetY = playerCar.y - canvas.height * 0.7;
    } else {
      const alive = population.filter(p=>!p.damaged);
      if(alive.length > 0){
        const best = alive.reduce((a,b)=> (a.distance > b.distance ? a : b));
        targetY = best.y - canvas.height*0.7;
      } else if(population.length > 0){
        targetY = population[0].y - canvas.height*0.7;
      }
    }
    
    // Smooth camera movement
    cameraY = cameraY * 0.9 + targetY * 0.1;
  }

  drawScene();

  generationDisplay.textContent = generation;
  aliveDisplay.textContent = population.filter(p=>!p.damaged).length;
  popDisplay.textContent = population.length;
  
  // Sort by distance for display
  const allCars = [...population];
  if(playerCar) allCars.push(playerCar);
  allCars.sort((a,b)=> b.distance - a.distance);
  
  if(allCars.length > 0){
    bestDistDisplay.textContent = Math.round(allCars[0].distance);
  }

  // Check if all AI cars are dead (but player might still be alive)
  const aiAlive = population.filter(p=>!p.damaged).length;
  if(aiAlive === 0 && (!playerCar || playerCar.damaged)){
    evaluateFitness();
    nextGeneration();
    if(playerCar && playerCar.damaged){
      playerCar = null; // Remove damaged player car
    }
  }

  if(running) animationId = requestAnimationFrame(loop);
}

/* DRAW */
function drawScene(){
  ctx.setTransform(1,0,0,1,0,0);
  ctx.clearRect(0,0,canvas.width,canvas.height);
  ctx.translate(0, -cameraY);

  // road background
  ctx.fillStyle = "#2f2f2f";
  ctx.fillRect(road.left - 1000, cameraY - 2000, road.width + 2000, 6000);

  // draw road/lane lines
  road.draw(ctx);

  // draw traffic
  for(let i=0;i<traffic.length;i++) traffic[i].draw(ctx, false);
  
  // draw AI population (except best)
  for(let i=0;i<population.length;i++) population[i].draw(ctx, false);
  
  // draw player car
  if(playerCar) playerCar.draw(ctx, false);
  
  // draw best AI car with sensors
  if(population.length > 0){
    const bestAI = population.reduce((a,b)=> (a.distance > b.distance ? a : b));
    if(!bestAI.damaged){
      bestAI.draw(ctx, true);
      ctx.beginPath();
      ctx.strokeStyle = "rgba(0,255,0,0.8)";
      ctx.lineWidth = 2;
      ctx.ellipse(bestAI.x, bestAI.y, 40, 20, 0, 0, Math.PI*2);
      ctx.stroke();
    }
  }
  
  // Draw controls status
  ctx.setTransform(1,0,0,1,0,0);
  if(playerCar && !playerCar.damaged){
    ctx.fillStyle = "rgba(0,0,0,0.7)";
    ctx.fillRect(10, 10, 200, 80);
    ctx.fillStyle = "#ff00ff";
    ctx.font = "14px Arial";
    ctx.fillText("PLAYER CAR ACTIVE", 20, 30);
    ctx.fillStyle = "white";
    ctx.font = "12px Arial";
    ctx.fillText(`Distance: ${Math.round(-playerCar.y)}`, 20, 50);
    ctx.fillText(`Speed: ${Math.round(playerCar.speed * 10)}`, 20, 70);
    ctx.fillText("Controls: WASD / Arrow Keys", 20, 90);
  }
}

/* Initialize */
initPopulation(Number(popRange.value));
popDisplay.textContent = population.length;
popVal.textContent = popRange.value;
mutVal.textContent = Number(mutRange.value).toFixed(2);
cameraY = population[0].y - canvas.height*0.7;
if(localStorage.getItem("bestBrain")){
  console.log("Saved best brain found. You can Load Best to seed population.");
}

/* Add global keyboard listener for player controls */
document.addEventListener('keydown', (e) => {
  // Prevent default behavior for game controls
  if(['ArrowUp','ArrowDown','ArrowLeft','ArrowRight','w','a','s','d'].includes(e.key.toLowerCase())){
    e.preventDefault();
  }
});

/* Instructions */
console.log("🎮 Player Controls:");
console.log("- Press 'Add Player Car' button to add a player-controlled car");
console.log("- Use WASD or Arrow Keys to control");
console.log("- Green circle = Best AI car");
console.log("- Purple car with green outline = Player car");