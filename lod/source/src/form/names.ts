/** Names of the fields in the PDF. Dots would split a name into levels. */
export const fieldName = (id: string, value?: string) => (value === undefined ? id : `${id}=${value}`).replace(/\./g, '_');
