import { createCanvas, GlobalFonts, loadImage } from "@napi-rs/canvas";
import { readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";

const asset = (path: string) => fileURLToPath(new URL(`../../../assets/${path}`, import.meta.url));

GlobalFonts.registerFromPath(asset("fonts/anton.ttf"), "Titulo");
GlobalFonts.registerFromPath(asset("fonts/sans.ttf"), "Texto");
GlobalFonts.registerFromPath(asset("fonts/han.ttf"), "Han");

export const MEMES = readdirSync(asset("memes")).map((file) => asset(`memes/${file}`));

/** Tarjeta de bienvenida con la foto de perfil. Sin avatar disponible dibuja la inicial. */
export async function welcomeCard(input: { name: string; avatarUrl: string | null; memberCount: number }): Promise<Buffer> {
  const [width, height] = [1000, 420];
  const canvas = createCanvas(width, height);
  const c = canvas.getContext("2d");

  const background = c.createLinearGradient(0, 0, width, height);
  background.addColorStop(0, "#12001f");
  background.addColorStop(0.55, "#3b0a45");
  background.addColorStop(1, "#06343d");
  c.fillStyle = background;
  c.fillRect(0, 0, width, height);
  c.fillStyle = "rgba(255,255,255,0.06)";
  c.font = "260px Han";
  c.fillText("歡迎", 440, 320);
  c.strokeStyle = "#fe2c55";
  c.lineWidth = 6;
  c.strokeRect(14, 14, width - 28, height - 28);

  const [x, y, radius] = [210, 210, 140];
  const avatar = input.avatarUrl ? await loadImage(input.avatarUrl).catch(() => null) : null;
  c.save();
  c.beginPath();
  c.arc(x, y, radius, 0, Math.PI * 2);
  c.clip();
  if (avatar) c.drawImage(avatar, x - radius, y - radius, radius * 2, radius * 2);
  else {
    c.fillStyle = "#25f4ee";
    c.fillRect(x - radius, y - radius, radius * 2, radius * 2);
    c.fillStyle = "#12001f";
    c.font = "160px Titulo";
    c.textAlign = "center";
    c.textBaseline = "middle";
    c.fillText(input.name.slice(0, 1).toUpperCase(), x, y);
  }
  c.restore();
  c.beginPath();
  c.arc(x, y, radius + 7, 0, Math.PI * 2);
  c.strokeStyle = "#25f4ee";
  c.lineWidth = 10;
  c.stroke();

  const fit = (text: string, family: string, size: number, max: number) => {
    do c.font = `${size--}px ${family}`;
    while (c.measureText(text).width > max && size > 20);
  };
  const line = (text: string, family: string, size: number, color: string, at: number) => {
    fit(text, family, size, 560);
    c.fillStyle = color;
    c.fillText(text, 400, at);
  };
  line("歡迎光臨", "Han", 46, "#25f4ee", 105);
  line("¡BIENVENIDO!", "Titulo", 100, "#ffffff", 220);
  line(input.name, "Texto, Han", 50, "#fe2c55", 295);
  line(`Eres el miembro #${input.memberCount} de la comunidad`, "Texto", 30, "#d9d2e9", 355);

  return canvas.toBuffer("image/png");
}
