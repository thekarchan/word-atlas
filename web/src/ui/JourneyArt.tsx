import small from "../assets/journey-768.webp";
import large from "../assets/journey-1440.webp";

export function JourneyArt({ className }: { className: string }) {
  return (
    <img
      className={className}
      src={small}
      srcSet={`${small} 768w, ${large} 1440w`}
      sizes={className === "onboard-art" ? "(max-width: 759px) 100vw, 680px" : "(max-width: 1200px) calc(100vw - 40px), 1160px"}
      width={768}
      height={512}
      alt=""
      decoding="async"
      fetchPriority="high"
    />
  );
}
