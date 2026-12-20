const normalizePaginationInteger = (value, defaultValue, min, max = Number.MAX_VALUE) => {
  if (
    (typeof value !== 'string' && typeof value !== 'number') ||
    (typeof value === 'string' && value.trim() === '')
  ) {
    return defaultValue;
  }
  const numericValue = Number(value);
  if (!Number.isFinite(numericValue)) {
    return defaultValue;
  }
  return Math.min(Math.max(Math.trunc(numericValue), min), max);
};

module.exports = { normalizePaginationInteger };
