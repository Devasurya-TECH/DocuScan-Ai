/**
 * A page image with OCR word boxes drawn on top, in blueprint line colour.
 * Words under `REVIEW_THRESHOLD` confidence get a red revision mark: those
 * are the ones a person should check. Boxes are stored in image pixels and
 * drawn as percentages, so they scale with the image.
 */
export const REVIEW_THRESHOLD = 0.6

export default function OcrOverlay({ src, width, height, words = [], showBoxes = true, onWordClick, alt }) {
  return (
    <div className="relative w-full overflow-hidden rounded-[2px] bg-white" style={{ aspectRatio: `${width} / ${height}` }}>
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
        const className = `ocr-box absolute rounded-[2px] ${uncertain ? 'border-[1.5px] border-[#E0481B] bg-[#E0481B]/20' : 'border border-[#2F5BD8]/45'}`
        return onWordClick ? (
          <button key={index} type="button" title={label} aria-label={label} style={style} onClick={() => onWordClick(word)}
            className={`${className} hover:bg-[#2F5BD8]/15`} />
        ) : <span key={index} title={label} style={style} className={className} />
      })}
    </div>
  )
}
