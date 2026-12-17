import * as THREE from 'three';

function goldGradient(context: CanvasRenderingContext2D, width: number) {
  const gold = context.createLinearGradient(0, 0, width, width * 0.58);
  gold.addColorStop(0, '#fff0b7');
  gold.addColorStop(0.18, '#c79d4e');
  gold.addColorStop(0.38, '#f2d889');
  gold.addColorStop(0.58, '#9d7035');
  gold.addColorStop(0.78, '#eed28c');
  gold.addColorStop(1, '#a1783b');
  return gold;
}

function drawLeaf(context: CanvasRenderingContext2D, x: number, y: number, rotation: number, size: number) {
  context.save();
  context.translate(x, y);
  context.rotate(rotation);
  context.beginPath();
  context.moveTo(0, 0);
  context.bezierCurveTo(-size * 0.9, -size * 0.64, -size * 0.82, -size * 1.25, 0, -size * 1.35);
  context.bezierCurveTo(size * 0.82, -size * 1.25, size * 0.9, -size * 0.64, 0, 0);
  context.stroke();
  context.beginPath();
  context.moveTo(0, 0);
  context.lineTo(0, -size * 1.28);
  context.stroke();
  context.restore();
}

function drawCornerBotanical(context: CanvasRenderingContext2D, x: number, y: number, scaleX: number, scaleY: number) {
  context.save();
  context.translate(x, y);
  context.scale(scaleX, scaleY);
  context.beginPath();
  context.moveTo(0, 0);
  context.bezierCurveTo(26, 105, 164, 126, 228, 284);
  context.stroke();
  drawLeaf(context, 28, 74, -0.82, 24);
  drawLeaf(context, 76, 120, 0.95, 26);
  drawLeaf(context, 123, 166, -0.91, 25);
  drawLeaf(context, 164, 215, 0.83, 22);
  drawLeaf(context, 184, 247, -0.78, 20);
  context.beginPath();
  context.arc(224, 278, 6, 0, Math.PI * 2);
  context.stroke();
  context.restore();
}

function drawWildflower(context: CanvasRenderingContext2D, centerX: number, baseY: number) {
  context.save();
  context.lineWidth = 3;
  context.beginPath();
  context.moveTo(centerX, baseY);
  context.bezierCurveTo(centerX - 18, baseY - 90, centerX + 14, baseY - 176, centerX, baseY - 280);
  context.stroke();
  drawLeaf(context, centerX - 5, baseY - 94, -0.98, 24);
  drawLeaf(context, centerX + 8, baseY - 153, 0.96, 28);
  drawLeaf(context, centerX - 5, baseY - 216, -0.88, 23);

  const flowerY = baseY - 301;
  for (let petal = 0; petal < 7; petal += 1) {
    const angle = petal * Math.PI * 2 / 7;
    context.beginPath();
    context.ellipse(centerX + Math.cos(angle) * 12, flowerY + Math.sin(angle) * 12, 7, 14, angle, 0, Math.PI * 2);
    context.stroke();
  }
  context.beginPath();
  context.arc(centerX, flowerY, 5, 0, Math.PI * 2);
  context.stroke();
  context.restore();
}

export async function makeCoverLetteringTexture() {
  try {
    await Promise.all([
      document.fonts.load('220px "Great Vibes"'),
      document.fonts.load('44px "Cormorant Garamond"'),
    ]);
  } catch {
    // The canvas uses cursive and serif fallbacks when remote fonts are unavailable.
  }

  const canvas = document.createElement('canvas');
  canvas.width = 1200;
  canvas.height = 1575;
  const context = canvas.getContext('2d');
  if (!context) return new THREE.CanvasTexture(canvas);

  const gold = goldGradient(context, canvas.width);
  context.strokeStyle = gold;
  context.lineWidth = 3;
  context.beginPath();
  context.roundRect(47, 47, 1106, 1481, 44);
  context.stroke();
  context.lineWidth = 1.4;
  context.beginPath();
  context.roundRect(66, 66, 1068, 1443, 34);
  context.stroke();

  context.save();
  context.strokeStyle = gold;
  context.lineWidth = 1.8;
  context.setLineDash([3, 11]);
  context.beginPath();
  context.roundRect(31, 31, 1138, 1513, 48);
  context.stroke();
  context.setLineDash([]);
  context.restore();

  context.strokeStyle = gold;
  context.lineWidth = 2.2;
  drawCornerBotanical(context, 84, 91, 1, 1);
  drawCornerBotanical(context, 1116, 91, -1, 1);
  drawCornerBotanical(context, 84, 1484, 1, -1);
  drawCornerBotanical(context, 1116, 1484, -1, -1);

  drawWildflower(context, 600, 604);
  drawWildflower(context, 548, 577);
  drawWildflower(context, 652, 585);

  context.textAlign = 'center';
  context.textBaseline = 'middle';
  context.shadowColor = 'rgba(255, 235, 177, .38)';
  context.shadowBlur = 8;
  context.fillStyle = gold;
  context.font = '220px "Great Vibes", cursive';
  context.fillText('Dear', 600, 803);
  context.fillText('Diary', 600, 1005);
  context.shadowBlur = 0;
  context.strokeStyle = gold;
  context.lineWidth = 1.6;
  context.beginPath();
  context.moveTo(388, 1156);
  context.quadraticCurveTo(490, 1134, 600, 1156);
  context.quadraticCurveTo(710, 1178, 812, 1156);
  context.stroke();
  context.font = '44px "Cormorant Garamond", Georgia, serif';
  context.letterSpacing = '8px';
  context.fillText('A PRIVATE PLACE FOR YOUR STORIES', 600, 1220);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}
