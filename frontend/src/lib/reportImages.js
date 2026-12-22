// Keep URLs and labels paired in storage and during edits. API responses retain
// the original flat images array for clients that only know about URLs.
export const REPORT_IMAGE_LIMIT = 30;
export const REPORT_IMAGE_LABELS = {
  start: 'Start of the Class',
  end: 'End of the Class',
  others: 'Others',
  general: 'General images',
};

export function reportImageEntries({ images, image_groups } = {}) {
  if (typeof images === 'string') {
    try { images = JSON.parse(images); } catch { return []; }
  }
  if (!Array.isArray(images)) return [];
  return images.flatMap((item, index) => {
    const url = typeof item === 'string' ? item : item?.url;
    if (typeof url !== 'string' || !url.trim()) return [];
    const group = image_groups?.[index] ?? item?.group;
    return [{ url, group: Object.hasOwn(REPORT_IMAGE_LABELS, group) ? group : 'general' }];
  });
}

export function reportImageFields(entries) {
  return { images: entries.map((item) => item.url), image_groups: entries.map((item) => item.group) };
}
