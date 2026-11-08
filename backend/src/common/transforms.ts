// For @Transform: strips the spaces around a string and leaves any other value to the validators.
export const trim = ({ value }: { value: unknown }): unknown => (typeof value === 'string' ? value.trim() : value);
