import { REPORT_IMAGE_LABELS } from '../../lib/reportImages.js';
import { WORKER_URL } from '../../lib/workerUrl.js';

export default function ReportImagePreview({ entries, onImageClick, onRemove, only }) {
  return Object.entries(REPORT_IMAGE_LABELS).map(([group, label]) => {
    if (only && only !== group) return null;
    const matches = entries.map((entry, index) => ({ ...entry, index })).filter((item) => item.group === group);
    if (!matches.length) return null;
    return (
      <section key={group} className={'report-image-group' + (onRemove ? '' : ' report-image-view')}>
        {!only && <h4>{label}</h4>}
        <div className={'upload-preview' + (only ? ' image-upload-preview' : '')}>
          {matches.map(({ url, index }, i) => {
            const src = url.startsWith('reports/') ? WORKER_URL + '/files/' + url : url;
            return (
              <div className="upload-thumb-wrap" key={index}>
                <button type="button" className="report-image-open" onClick={() => onImageClick(src)}>
                  <img className="upload-thumb" src={src} alt={label + ' ' + (i + 1)} />
                </button>
                {onRemove && (
                  <button type="button" className="upload-thumb-remove" aria-label={'Remove ' + label + ' ' + (i + 1)}
                    onClick={() => onRemove(index)}>
                    <i className="fa-solid fa-xmark" aria-hidden="true" />
                  </button>
                )}
              </div>
            );
          })}
        </div>
      </section>
    );
  });
}
