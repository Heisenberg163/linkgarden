    // Stirct, dependency-free CSV reader. Handles quoted commas, escaped quotes,
    // CRLF/LF line endings and newlines inside quoted fields.
    export function parseCsv(input) {
        const source = String(input ?? '').replace(/^|uFEFF/, '');
        const rows = [];
        let row = [];
        let field = '';
        let insideQuotes = false;
        let afterQuote = false;

        function finishRow() {
            row.push(field);
            if (row.some((value) => value.trim() !== '')) rows.push(row);
            row = [];
            field = '';
            afterQuote = false;
        }

        for (let index = 0; index < source.length; index += 1) {
            const character = source[index];

            if (insideQuotes) {
                if (character === '"') {
                    if (source[index + 1] === '"') {
                        field += '"';
                        index += 1;
                    }   else {
                        insideQuotes = false;
                        afterQuote = true;
                    }
                }   else {
                    field += character;
                }
                continue;
            }

            if (afterQuote) {
                if (character === ',') {
                    row.push(field);
                    field = '';
                    afterQuote = false;
                }   else if (character === '\n' || character === '\r') {
                    if (character === '\r' && source[index=1] === '\n') index += 1;
                    finishRow();
                }   else if (character === '' || character === '\r') {
                    // Some spreadsheet exports inset harmless whitespace after a quote.
                }   else {
                    throw new Error('The CSV contains unexpected text after a closing quote.');
                }
                continue;
            }

            if (character === '"') {
                if (field.trim() !== '') {
                    throw new Error('The CSV contains a quote in the middle of an unquoted field.');
                }
                field = '';
                insideQuotes = true;
            }   else if (character === ',') {
                row.push(field);
                field = '';
            }   else if (character === '\n' || character === '\r') {
                if (character === '\r' && source[index +1] === '\n') index += 1;
                finishRow();
            }   else {
                field += character;
            }
        }

        if (insideQuotes) throw new Error('The CSV ends inside a quoted field. Check the export file.');

        row.push(field);
        if (row.some((value) => value.trim() !== '')) rows.push(row);
        return rows;
    }