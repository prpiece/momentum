import iconSvg from "../../assets/app-icon.svg?raw";

/** The app mark (assets/app-icon.svg, D385) with the accent for its tile, as PNG bytes for the taskbar and tray. */
export async function appIconPng(accent: string): Promise<Uint8Array> {
  const svg = iconSvg.replace('width="1024" height="1024"', 'width="256" height="256"').replace(/#0157FE/g, accent);
  const img = new Image();
  img.src = `data:image/svg+xml,${encodeURIComponent(svg)}`;
  await img.decode();
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 256;
  canvas.getContext("2d")?.drawImage(img, 0, 0);
  const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, "image/png"));
  if (!blob) throw new Error("Couldn't render the app icon");
  return new Uint8Array(await blob.arrayBuffer());
}
