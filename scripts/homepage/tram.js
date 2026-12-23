// The close-up in the home atlas traces actual OSM lines on the terrain
// texture. Drawing before shading keeps tracks under trees and station roofs.
function paintTramLines(context, rails) {
  if (!rails?.length) return;
  context.save();
  context.lineCap = 'round';
  context.lineJoin = 'round';
  context.beginPath();
  for (const { kind, p } of rails) {
    if (kind !== 'tram' || p.length < 2) continue;
    context.moveTo(...p[0]);
    for (const point of p.slice(1)) context.lineTo(...point);
  }
  // Widths in metres. Both running rails and their edging form one path.
  for (const [width, color] of [[2.35, '#5d5a4e'], [1.9, '#d8b777'], [1, '#726955']]) {
    context.strokeStyle = color;
    context.lineWidth = width;
    context.stroke();
  }
  context.restore();
}
