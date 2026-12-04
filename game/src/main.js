// Starlight Expedition — bootstrap: size the canvas to the window and start the game.
import { createGame, VIEW_W, VIEW_H } from './game.js';

const canvas = document.getElementById('game');

function fit() {
  const scale = Math.min(window.innerWidth / VIEW_W, window.innerHeight / VIEW_H);
  canvas.style.width = `${Math.floor(VIEW_W * scale)}px`;
  canvas.style.height = `${Math.floor(VIEW_H * scale)}px`;
}

window.addEventListener('resize', fit);
fit();

createGame(canvas);
