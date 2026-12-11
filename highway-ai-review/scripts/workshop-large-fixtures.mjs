import fs from "node:fs/promises";
import path from "node:path";
import { PDFDocument, StandardFonts, rgb, drawObject, popGraphicsState, pushGraphicsState, scale, translate } from "pdf-lib";
import fontkit from "@pdf-lib/fontkit";

const dir = path.resolve("../../evidence/workshop-large");
await fs.mkdir(dir, { recursive: true });
const fontBytes = await fs.readFile(process.env.HIGHWAY_DEMO_FONT ?? "C:/Windows/Fonts/kaiu.ttf");
for (const [mb, count] of [[10, 120], [30, 300], [50, 500], [100, 500]]) {
  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  pdf.registerFontkit(fontkit);
  const chinese = await pdf.embedFont(fontBytes, { subset: true });
  const side = Math.round(Math.sqrt(mb * 1_000_000 / (count * 3)));
  for (let index = 1; index <= count; index++) {
    const page = pdf.addPage([612, 792]);
    const text = (content, y, size = 11) => page.drawText(content, { x: 48, y, size, font, color: rgb(0.08, 0.12, 0.18) });
    text("Synthetic highway inspection - survey log", 743, 20);
    text("Record " + index + " / " + count + " | Chainage " + (13 + Math.floor(index / 5)) + " km +" + (index % 5) * 200 + " m", 699);
    text("Survey conditions: dry; visual review and surface profile cross-check.", 675);
    text("Instrument record: transverse surface elevation (blue low, red high).", 651);
    const pixels = Buffer.allocUnsafe(side * side * 3);
    for (let row = 0; row < side; row++) {
      for (let col = 0; col < side; col++) {
        const i = (row * side + col) * 3;
        const pavement = Math.sin(row * 0.08 + index * 0.04) * 35 + Math.sin(col * 0.045) * 22;
        const deformation = 65 * Math.exp(-(((col - side * (0.28 + (index % 20) / 60)) / (side * 0.17)) ** 2));
        const signal = Math.round(Math.min(255, Math.max(0, 100 + pavement + deformation + (row * 13 + col * 29 + index) % 11)));
        pixels[i] = signal;
        pixels[i + 1] = 160 - Math.abs(signal - 120);
        pixels[i + 2] = 255 - signal;
      }
    }
    const raster = pdf.context.stream(pixels, { Type: "XObject", Subtype: "Image", Width: side, Height: side,
      ColorSpace: "DeviceRGB", BitsPerComponent: 8 });
    const map = page.node.newXObject("SurfaceSurvey", pdf.context.register(raster));
    // Apply the same graphics operators used by pdf-lib for inline image placement.
    page.pushOperators(pushGraphicsState(), translate(48, 167), scale(510, 462), drawObject(map), popGraphicsState());
    text("Field observations: survey vehicles stayed in the designated lane.", 144);
    if (index === count - 1) page.drawText("巡查統計以本月巡查紀錄為準，最終結果載於次頁。", { x: 48, y: 120, font: chinese, size: 11 });
    if (index === count) {
      text("Final inspected measurement: concrete compressive strength is 210 kgf/cm2.", 120);
      page.drawText("夜間經常巡查：本月實際完成 0 次，查核日期為月底。", { x: 48, y: 96, font: chinese, size: 11 });
    }
    text("Physical PDF page " + index, 42);
  }
  const file = path.join(dir, "survey-" + mb + "MB-" + count + "p.pdf");
  const bytes = await pdf.save();
  await fs.writeFile(file, bytes);
  console.log(file, bytes.length, count);
}
