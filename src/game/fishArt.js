import { SPECIES } from '../data/catalog.js';

export function drawSpeciesVector(ctx, speciesId, wag = 0, excited = false) {
  const spec = SPECIES[speciesId];
  if (!spec) return;

  if (spec.isMahi && excited) {
    ctx.shadowColor = '#00f5d4';
    ctx.shadowBlur = 14;
  }

  if (spec.shape === 'mahi_bull' || spec.shape === 'mahi_cow') {
    drawMahiMahiBody(ctx, spec, wag, excited);
  } else if (spec.shape === 'sailfish') {
    drawSailfishBody(ctx, spec, wag);
  } else if (spec.shape === 'tuna') {
    drawTunaBody(ctx, spec, wag);
  } else if (spec.shape === 'wahoo' || spec.shape === 'barracuda') {
    drawSlenderPredatorBody(ctx, spec, wag);
  } else if (spec.shape === 'flying') {
    drawFlyingFishBody(ctx, spec, wag);
  } else if (spec.shape === 'marble_trout') {
    drawMarbleTroutBody(ctx, spec, wag, excited);
  } else if (spec.shape === 'trout') {
    drawTroutBody(ctx, spec, wag);
  } else if (spec.shape === 'grayling') {
    drawGraylingBody(ctx, spec, wag);
  } else {
    drawCoarseRiverBody(ctx, spec, wag);
  }
}

function drawMahiMahiBody(ctx, spec, wag, excited) {
  const isBull = spec.shape === 'mahi_bull';
  const tailWag = wag * 5.5;

  ctx.fillStyle = excited ? '#22d3ee' : spec.colors.fin;
  ctx.beginPath();
  ctx.moveTo(isBull ? 22 : 16, -11);
  ctx.quadraticCurveTo(4, -24, -18, -12);
  ctx.lineTo(-32, -4 + tailWag * 0.4);
  ctx.lineTo(-28, -2 + tailWag * 0.4);
  ctx.lineTo(18, -5);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = spec.colors.tail;
  ctx.beginPath();
  ctx.moveTo(-2, 8);
  ctx.lineTo(-28, 3 + tailWag * 0.4);
  ctx.lineTo(-20, 9 + tailWag * 0.3);
  ctx.closePath();
  ctx.fill();

  ctx.beginPath();
  ctx.moveTo(-30, tailWag * 0.45);
  ctx.lineTo(-46, -13 + tailWag);
  ctx.lineTo(-37, tailWag * 0.65);
  ctx.lineTo(-46, 13 + tailWag);
  ctx.closePath();
  ctx.fill();

  const grad = ctx.createLinearGradient(0, -14, 0, 12);
  grad.addColorStop(0, excited ? '#0ea5e9' : spec.colors.top);
  grad.addColorStop(0.45, excited ? '#00e5b0' : spec.colors.mid);
  grad.addColorStop(1, spec.colors.bottom);

  ctx.fillStyle = grad;
  ctx.beginPath();
  if (isBull) {
    ctx.moveTo(31, 3);
    ctx.quadraticCurveTo(33, -12, 23, -14);
    ctx.quadraticCurveTo(5, -13, -32, -3 + tailWag * 0.45);
    ctx.lineTo(-32, 3 + tailWag * 0.45);
    ctx.quadraticCurveTo(-2, 12, 24, 9);
    ctx.quadraticCurveTo(30, 8, 31, 3);
  } else {
    ctx.moveTo(32, 1);
    ctx.quadraticCurveTo(26, -11, 14, -12);
    ctx.quadraticCurveTo(-6, -11, -32, -3 + tailWag * 0.45);
    ctx.lineTo(-32, 3 + tailWag * 0.45);
    ctx.quadraticCurveTo(-2, 11, 22, 8);
    ctx.quadraticCurveTo(30, 6, 32, 1);
  }
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = spec.colors.spots;
  for (let i = 0; i < 6; i++) {
    ctx.beginPath();
    ctx.arc(14 - i * 6.5, -4 + (i % 2) * 4, 1.3, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.fillStyle = 'rgba(250, 204, 21, 0.85)';
  ctx.beginPath();
  ctx.ellipse(12, 3, 7, 2.3, -0.35 + wag * 0.08, 0, Math.PI * 2);
  ctx.fill();

  drawEye(ctx, 23.4, -3);
}

function drawTroutBody(ctx, spec, wag) {
  const tw = wag * 4.5;

  // Dorsal & adipose fin
  ctx.fillStyle = spec.colors.fin;
  ctx.beginPath();
  ctx.moveTo(4, -9);
  ctx.lineTo(-4, -18);
  ctx.lineTo(-10, -16);
  ctx.lineTo(-9, -8);
  ctx.closePath();
  ctx.fill();

  // Adipose fin (salmonid hallmark)
  ctx.beginPath();
  ctx.ellipse(-20, -7 + tw * 0.25, 4, 2.5, -0.3, 0, Math.PI * 2);
  ctx.fill();

  // Tail fin
  ctx.fillStyle = spec.colors.tail;
  ctx.beginPath();
  ctx.moveTo(-28, tw * 0.45);
  ctx.lineTo(-42, -12 + tw);
  ctx.quadraticCurveTo(-37, tw * 0.65, -42, 12 + tw);
  ctx.closePath();
  ctx.fill();

  // Anal & pelvic fins
  ctx.fillStyle = spec.colors.fin;
  ctx.beginPath();
  ctx.moveTo(-12, 8);
  ctx.lineTo(-20, 15 + tw * 0.2);
  ctx.lineTo(-22, 6);
  ctx.closePath();
  ctx.fill();

  // Main trout body
  const grad = ctx.createLinearGradient(0, -11, 0, 11);
  grad.addColorStop(0, spec.colors.top);
  grad.addColorStop(0.55, spec.colors.mid);
  grad.addColorStop(1, spec.colors.bottom);
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.moveTo(32, 1);
  ctx.quadraticCurveTo(22, -11, 2, -11);
  ctx.quadraticCurveTo(-18, -10, -29, -3 + tw * 0.45);
  ctx.lineTo(-29, 3 + tw * 0.45);
  ctx.quadraticCurveTo(-16, 10, 4, 11);
  ctx.quadraticCurveTo(23, 10, 32, 1);
  ctx.closePath();
  ctx.fill();

  // Rainbow stripe or Brown trout red-haloed spots
  if (spec.id.includes('rainbow')) {
    ctx.fillStyle = 'rgba(244, 114, 182, 0.55)';
    ctx.beginPath();
    ctx.ellipse(2, 0, 22, 3.2, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  for (let i = 0; i < 8; i++) {
    const sx = 14 - i * 4.8;
    const sy = -3 + ((i * 7) % 5) - 1;
    if (!spec.id.includes('rainbow')) {
      ctx.fillStyle = 'rgba(254, 240, 138, 0.7)';
      ctx.beginPath();
      ctx.arc(sx, sy, 1.9, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.fillStyle = spec.colors.spots;
    ctx.beginPath();
    ctx.arc(sx, sy, 1.2, 0, Math.PI * 2);
    ctx.fill();
  }

  // Pectoral fin
  ctx.fillStyle = spec.colors.fin;
  ctx.beginPath();
  ctx.ellipse(14, 6, 6.5, 2.4, -0.3 + wag * 0.08, 0, Math.PI * 2);
  ctx.fill();

  drawEye(ctx, 23.5, -2.2);
}

function drawMarbleTroutBody(ctx, spec, wag, excited) {
  const tw = wag * 5.0;

  ctx.fillStyle = spec.colors.fin;
  ctx.beginPath();
  ctx.moveTo(4, -10);
  ctx.lineTo(-4, -19);
  ctx.lineTo(-12, -17);
  ctx.lineTo(-10, -8);
  ctx.closePath();
  ctx.fill();

  ctx.beginPath();
  ctx.ellipse(-21, -7 + tw * 0.25, 4.2, 2.6, -0.3, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = spec.colors.tail;
  ctx.beginPath();
  ctx.moveTo(-29, tw * 0.45);
  ctx.lineTo(-45, -13 + tw);
  ctx.quadraticCurveTo(-39, tw * 0.65, -45, 13 + tw);
  ctx.closePath();
  ctx.fill();

  const grad = ctx.createLinearGradient(0, -12, 0, 12);
  grad.addColorStop(0, spec.colors.top);
  grad.addColorStop(0.55, excited ? '#6ee7b7' : spec.colors.mid);
  grad.addColorStop(1, spec.colors.bottom);
  ctx.fillStyle = grad;
  ctx.beginPath();
  // Larger predatory head & kype jaw on Marble Trout
  ctx.moveTo(36, 2);
  ctx.quadraticCurveTo(25, -12, 2, -12);
  ctx.quadraticCurveTo(-18, -10, -30, -3.5 + tw * 0.45);
  ctx.lineTo(-30, 3.5 + tw * 0.45);
  ctx.quadraticCurveTo(-16, 11, 5, 11.5);
  ctx.quadraticCurveTo(26, 10, 36, 2);
  ctx.closePath();
  ctx.fill();

  // Iconic labyrinthine marbling stripes across body!
  ctx.strokeStyle = 'rgba(15, 23, 42, 0.58)';
  ctx.lineWidth = 2.0;
  ctx.lineCap = 'round';
  for (let i = -20; i <= 18; i += 6) {
    ctx.beginPath();
    ctx.moveTo(i, -8);
    ctx.bezierCurveTo(i + 3, -3, i - 4, 2, i + 2, 6);
    ctx.stroke();
  }

  // Hybrid carries a couple subtle red specks
  if (spec.id === 'marble_hybrid') {
    ctx.fillStyle = '#dc2626';
    ctx.beginPath();
    ctx.arc(6, 0, 1.3, 0, Math.PI * 2);
    ctx.arc(-8, -1, 1.3, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.fillStyle = spec.colors.fin;
  ctx.beginPath();
  ctx.ellipse(15, 6.5, 7, 2.5, -0.3 + wag * 0.08, 0, Math.PI * 2);
  ctx.fill();

  drawEye(ctx, 26, -2.5);
}

function drawGraylingBody(ctx, spec, wag) {
  const tw = wag * 4.5;

  // Spectacular tall spotted grayling banner dorsal fin!
  const finGrad = ctx.createLinearGradient(0, -24, 0, -6);
  finGrad.addColorStop(0, spec.colors.fin);
  finGrad.addColorStop(1, '#38bdf8');
  ctx.fillStyle = finGrad;
  ctx.beginPath();
  ctx.moveTo(6, -8);
  ctx.quadraticCurveTo(-2, -25, -16, -21);
  ctx.lineTo(-14, -7);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = spec.colors.spots;
  ctx.beginPath();
  ctx.arc(-4, -15, 1.3, 0, Math.PI * 2);
  ctx.arc(-10, -14, 1.3, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = spec.colors.tail;
  ctx.beginPath();
  ctx.moveTo(-27, tw * 0.4);
  ctx.lineTo(-41, -11 + tw);
  ctx.lineTo(-34, tw * 0.6);
  ctx.lineTo(-41, 11 + tw);
  ctx.closePath();
  ctx.fill();

  const grad = ctx.createLinearGradient(0, -10, 0, 10);
  grad.addColorStop(0, spec.colors.top);
  grad.addColorStop(0.55, spec.colors.mid);
  grad.addColorStop(1, spec.colors.bottom);
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.ellipse(0, 0, 29, 9.5, 0, 0, Math.PI * 2);
  ctx.fill();

  drawEye(ctx, 20, -2);
}

function drawCoarseRiverBody(ctx, spec, wag) {
  const tw = wag * 4.2;

  ctx.fillStyle = spec.colors.fin;
  ctx.beginPath();
  ctx.moveTo(2, -9);
  ctx.lineTo(-4, -18);
  ctx.lineTo(-10, -9);
  ctx.closePath();
  ctx.fill();

  ctx.beginPath();
  ctx.moveTo(-4, 9);
  ctx.lineTo(-12, 16);
  ctx.lineTo(-14, 7);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = spec.colors.tail;
  ctx.beginPath();
  ctx.moveTo(-27, tw * 0.4);
  ctx.lineTo(-40, -11 + tw);
  ctx.lineTo(-33, tw * 0.6);
  ctx.lineTo(-40, 11 + tw);
  ctx.closePath();
  ctx.fill();

  const grad = ctx.createLinearGradient(0, -10, 0, 10);
  grad.addColorStop(0, spec.colors.top);
  grad.addColorStop(0.55, spec.colors.mid);
  grad.addColorStop(1, spec.colors.bottom);
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.ellipse(0, 0, 30, 10, 0, 0, Math.PI * 2);
  ctx.fill();

  if (spec.id === 'barbel') {
    // Barbels on snout
    ctx.strokeStyle = '#d97706';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(28, 3);
    ctx.lineTo(33, 8);
    ctx.moveTo(25, 4);
    ctx.lineTo(29, 9);
    ctx.stroke();
  }

  drawEye(ctx, 21, -2);
}

function drawSailfishBody(ctx, spec, wag) {
  const tw = wag * 6;
  ctx.fillStyle = spec.colors.fin;
  ctx.beginPath();
  ctx.moveTo(18, -7);
  ctx.quadraticCurveTo(6, -34, -14, -28);
  ctx.quadraticCurveTo(-24, -18, -28, -4 + tw * 0.3);
  ctx.lineTo(14, -5);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = spec.colors.tail;
  ctx.beginPath();
  ctx.moveTo(-36, tw * 0.4);
  ctx.lineTo(-54, -16 + tw);
  ctx.lineTo(-42, tw * 0.6);
  ctx.lineTo(-54, 16 + tw);
  ctx.closePath();
  ctx.fill();

  const grad = ctx.createLinearGradient(0, -10, 0, 10);
  grad.addColorStop(0, spec.colors.top);
  grad.addColorStop(0.55, spec.colors.mid);
  grad.addColorStop(1, spec.colors.bottom);
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.moveTo(52, 0);
  ctx.lineTo(28, -4);
  ctx.quadraticCurveTo(6, -12, -36, -3 + tw * 0.4);
  ctx.lineTo(-36, 3 + tw * 0.4);
  ctx.quadraticCurveTo(6, 11, 28, 3);
  ctx.closePath();
  ctx.fill();

  drawEye(ctx, 24, -2);
}

function drawTunaBody(ctx, spec, wag) {
  const tw = wag * 5;
  ctx.fillStyle = spec.colors.tail;
  ctx.beginPath();
  ctx.moveTo(-30, tw * 0.4);
  ctx.lineTo(-44, -14 + tw);
  ctx.lineTo(-36, tw * 0.6);
  ctx.lineTo(-44, 14 + tw);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = spec.colors.fin;
  ctx.beginPath();
  ctx.moveTo(4, -12);
  ctx.quadraticCurveTo(-4, -24, -10, -22);
  ctx.lineTo(-5, -10);
  ctx.closePath();
  ctx.fill();
  ctx.beginPath();
  ctx.moveTo(2, 11);
  ctx.quadraticCurveTo(-6, 22, -11, 20);
  ctx.lineTo(-5, 9);
  ctx.closePath();
  ctx.fill();

  const grad = ctx.createLinearGradient(0, -14, 0, 14);
  grad.addColorStop(0, spec.colors.top);
  grad.addColorStop(0.5, spec.colors.mid);
  grad.addColorStop(1, spec.colors.bottom);
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.ellipse(0, 0, 32, 13, 0, 0, Math.PI * 2);
  ctx.fill();

  drawEye(ctx, 21.4, -2.5);
}

function drawSlenderPredatorBody(ctx, spec, wag) {
  const tw = wag * 5;
  ctx.fillStyle = spec.colors.tail;
  ctx.beginPath();
  ctx.moveTo(-36, tw * 0.4);
  ctx.lineTo(-48, -11 + tw);
  ctx.lineTo(-41, tw * 0.6);
  ctx.lineTo(-48, 11 + tw);
  ctx.closePath();
  ctx.fill();

  const grad = ctx.createLinearGradient(0, -8, 0, 8);
  grad.addColorStop(0, spec.colors.top);
  grad.addColorStop(0.5, spec.colors.mid);
  grad.addColorStop(1, spec.colors.bottom);
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.moveTo(40, 0);
  ctx.quadraticCurveTo(18, -9, -36, -3 + tw * 0.4);
  ctx.lineTo(-36, 3 + tw * 0.4);
  ctx.quadraticCurveTo(18, 9, 40, 0);
  ctx.closePath();
  ctx.fill();

  ctx.strokeStyle = spec.colors.spots;
  ctx.lineWidth = 1.6;
  for (let x = -22; x <= 14; x += 6) {
    ctx.beginPath();
    ctx.moveTo(x, -6);
    ctx.lineTo(x - 1.5, 4);
    ctx.stroke();
  }

  drawEye(ctx, 26.5, -1.5);
}

function drawFlyingFishBody(ctx, spec, wag) {
  const tw = wag * 4;
  ctx.fillStyle = spec.colors.mid;
  ctx.beginPath();
  ctx.ellipse(0, 0, 20, 5.5, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = 'rgba(186, 230, 253, 0.85)';
  ctx.beginPath();
  ctx.ellipse(-2, -9, 13, 4.5, -0.28, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = spec.colors.tail;
  ctx.beginPath();
  ctx.moveTo(-20, tw * 0.3);
  ctx.lineTo(-28, -7 + tw);
  ctx.lineTo(-28, 9 + tw);
  ctx.closePath();
  ctx.fill();

  drawEye(ctx, 14, -1.2);
}

function drawEye(ctx, x, y) {
  ctx.fillStyle = '#fef08a';
  ctx.beginPath();
  ctx.arc(x, y, 2.3, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#0f172a';
  ctx.beginPath();
  ctx.arc(x + 0.4, y, 1.35, 0, Math.PI * 2);
  ctx.fill();
}
