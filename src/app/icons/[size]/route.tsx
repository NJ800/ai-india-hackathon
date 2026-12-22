import { ImageResponse } from "next/og";

/** PWA icons: the Twiggy "T" mark. "maskable" keeps the letter inside the safe zone. */
const SIZES = { "192": 192, "512": 512, maskable: 512 } as const;
type Size = keyof typeof SIZES;

export const dynamicParams = false;
export function generateStaticParams() {
  return Object.keys(SIZES).map((size) => ({ size }));
}

export async function GET(_req: Request, { params }: { params: Promise<{ size: string }> }) {
  const { size } = await params;
  const px = SIZES[size as Size];
  const maskable = size === "maskable";
  return new ImageResponse(
    <div
      style={{
        width: "100%",
        height: "100%",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        background: "#C2410C",
        borderRadius: maskable ? 0 : px * 0.22,
        color: "#fff",
        fontSize: px * (maskable ? 0.45 : 0.62),
        fontWeight: 700,
        fontFamily: "Georgia, serif",
      }}
    >
      T
    </div>,
    { width: px, height: px },
  );
}
