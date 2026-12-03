export function deliverDownload(blob: Blob, sourceName: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = (sourceName.replace(/\.[^.]+$/, '') || 'focus-stack') + '-stack.png';
  document.body.append(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 30000);
}
