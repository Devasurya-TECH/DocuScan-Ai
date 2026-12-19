/**
 * A page image with the OCR word boxes drawn on top.
 * Words below `threshold` confidence get a highlighter mark: those are the
 * ones a person should check. Coordinates are stored in image pixels and
 * drawn as percentages, so the overlay scales with the image.
 */
export const REVIEW_THRESHOLD = 0.6

export default function OcrOverlay({ src, width, height, words = [], showBoxes = true, onWordClick, alt, children }) {
  return (
    <div className="relative w-full" style={{ aspectRatio: `${width} / ${height}` }}>
      <img src={src} alt={alt} className="absolute inset-0 h-full w-full select-none" draggable="false" />
      {showBoxes && words.map((word, index) => {
        const [x0, y0, x1, y1] = word.box
        const uncertain = word.confidence < REVIEW_THRESHOLD
        const style = {
          left: `${(x0 / width) * 100}%`,
          top: `${(y0 / height) * 100}%`,
          width: `${((x1 - x0) / width) * 100}%`,
          height: `${((y1 - y0) / height) * 100}%`,
        }
        const label = `${word.text}: ${Math.round(word.confidence * 100)}% confidence`
        return onWordClick ? (
          <button key={index} type="button" title={label} aria-label={label} style={style} onClick={() => onWordClick(word)}
            className={uncertain ? 'absolute rounded-[2px] bg-marker/60 mix-blend-multiply ring-1 ring-marker-deep' : 'absolute rounded-[2px] ring-1 ring-ink/25 hover:bg-ink/10'} />
        ) : (
          <span key={index} title={label} style={style}
            className={uncertain ? 'absolute rounded-[2px] bg-marker/60 mix-blend-multiply ring-1 ring-marker-deep' : 'absolute rounded-[2px] ring-1 ring-ink/25'} />
        )
      })}
      {children}
    </div>
  )
}
