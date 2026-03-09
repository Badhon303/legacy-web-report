/**
 * db-adapter.js
 * PostgreSQL adapter with MSSQL-compatible API.
 */

const { Pool } = require('pg');
require('dotenv').config();

// PostgreSQL connection pool (reads from .env)
const pgPool = new Pool({
    user:     process.env.PG_USER     || 'javed',
    password: process.env.PG_PASSWORD || 'javed123',
    host:     process.env.PG_HOST     || '127.0.0.1',
    port:     parseInt(process.env.PG_PORT) || 5433,
    database: process.env.PG_DATABASE || 'supplyappdb',
});

pgPool.on('error', (err) => {
    console.error('PostgreSQL pool error:', err.message);
});

// Case-insensitive proxy for result rows
// MSSQL returns columns in original case, PG returns lowercase.
// This proxy lets code access row.Username, row.username, row.USERNAME etc.
function caseInsensitiveRow(row) {
    return new Proxy(row, {
        get(target, prop) {
            if (typeof prop !== 'string') return target[prop];
            if (prop in target) return target[prop];
            const lower = prop.toLowerCase();
            if (lower in target) return target[lower];
            const key = Object.keys(target).find(k => k.toLowerCase() === lower);
            return key ? target[key] : undefined;
        },
        has(target, prop) {
            if (prop in target) return true;
            const lower = prop.toLowerCase();
            return Object.keys(target).some(k => k.toLowerCase() === lower);
        }
    });
}

// Transform MSSQL SQL to PostgreSQL SQL
function transformSQL(sql) {
    let pg = sql;

    // Remove dbo. prefix (case-insensitive)
    pg = pg.replace(/\bdbo\./gi, '');

    // OUTPUT INSERTED.colname -> RETURNING colname
    pg = pg.replace(/\bOUTPUT\s+INSERTED\.(\[?[\w]+\]?)/gi, 'RETURNING $1');

    // GETDATE() -> NOW()
    pg = pg.replace(/\bGETDATE\(\)/gi, 'NOW()');

    // ISNULL(x, y) -> COALESCE(x, y)
    pg = pg.replace(/\bISNULL\s*\(/gi, 'COALESCE(');

    // LEN(x) -> LENGTH(x)
    pg = pg.replace(/\bLEN\s*\(/gi, 'LENGTH(');

    // CHARINDEX(sub, str) -> STRPOS(str, sub)  [args are reversed!]
    pg = pg.replace(/\bCHARINDEX\s*\(\s*([^,]+),\s*([^)]+)\)/gi, (_, sub, str) => `STRPOS(${str.trim()}, ${sub.trim()})`);

    // CONVERT(DATE, col, style) -> (col)::DATE or col::DATE
    pg = pg.replace(/\bCONVERT\s*\(\s*DATE\s*,\s*([^,)]+?)\s*,\s*\d+\s*\)/gi, (_, col) => `(${col.trim()})::DATE`);

    // CONVERT(type, col) -> col::type  (simple 2-arg form)
    pg = pg.replace(/\bCONVERT\s*\(\s*(INT|BIGINT|FLOAT|DECIMAL|VARCHAR|NVARCHAR)\s*,\s*([^)]+)\)/gi, (_, type, col) => {
        const pgType = type.toUpperCase() === 'NVARCHAR' ? 'TEXT' : type.toUpperCase();
        return `(${col.trim()})::${pgType}`;
    });

    // CAST(... AS INT) - INT is fine in PG, just keep CAST
    // CAST is standard SQL - no change needed

    // SELECT TOP N ... -> SELECT ... LIMIT N
    // Handle: SELECT TOP N col FROM ... -> SELECT col FROM ... LIMIT N
    pg = pg.replace(/\bSELECT\s+TOP\s+(\d+)\b/gi, (_, n) => `SELECT /*LIMIT:${n}*/`);
    // Now add LIMIT at the end if /*LIMIT:N*/ marker found
    pg = pg.replace(/\/\*LIMIT:(\d+)\*\//g, (_, n) => {
        // We'll add LIMIT at the end of the query for this marker
        return ``;
    });
    // Better approach for TOP
    pg = pg.replace(/\bSELECT\s+TOP\s+(\d+)\s+/gi, (_, n) => `SELECT_TOP_${n} `);

    // DATEFROMPARTS(y, m, d) -> MAKE_DATE(y, m, d)
    pg = pg.replace(/\bDATEFROMPARTS\s*\(/gi, 'MAKE_DATE(');

    // YEAR(col) -> EXTRACT(YEAR FROM col)::INTEGER
    pg = pg.replace(/\bYEAR\s*\(([^)]+)\)/gi, (_, col) => `EXTRACT(YEAR FROM ${col})::INTEGER`);

    // MONTH(col) -> EXTRACT(MONTH FROM col)::INTEGER
    pg = pg.replace(/\bMONTH\s*\(([^)]+)\)/gi, (_, col) => `EXTRACT(MONTH FROM ${col})::INTEGER`);

    // DAY(col) -> EXTRACT(DAY FROM col)::INTEGER
    pg = pg.replace(/\bDAY\s*\(([^)]+)\)/gi, (_, col) => `EXTRACT(DAY FROM ${col})::INTEGER`);

    // DATEADD(part, n, date) -> date + INTERVAL 'n part'
    pg = pg.replace(/\bDATEADD\s*\(\s*(\w+)\s*,\s*([^,]+)\s*,\s*([^)]+)\s*\)/gi,
        (_, part, amount, date) => `(${date.trim()} + INTERVAL '${amount.trim()} ${part}')`);

    // DATEDIFF(part, date1, date2) -> EXTRACT(EPOCH FROM (date2 - date1))
    pg = pg.replace(/\bDATEDIFF\s*\(\s*(\w+)\s*,\s*([^,]+)\s*,\s*([^)]+)\s*\)/gi,
        (_, part, d1, d2) => {
            if (part.toLowerCase() === 'day') return `((${d2.trim()})::DATE - (${d1.trim()})::DATE)`;
            return `EXTRACT(${part.toUpperCase()} FROM AGE(${d2.trim()}, ${d1.trim()}))`;
        });

    // FORMAT(col, 'MMM-yyyy') -> TO_CHAR(col, 'Mon-YYYY')
    // FORMAT(col, 'yyyy-MM') -> TO_CHAR(col, 'YYYY-MM')  etc.
    pg = pg.replace(/\bFORMAT\s*\(([^,]+),\s*'([^']+)'\s*\)/gi, (_, col, fmt) => {
        // Convert MSSQL format string to PostgreSQL TO_CHAR format
        let pgFmt = fmt
            .replace(/yyyy/gi, 'YYYY')
            .replace(/yy/gi, 'YY')
            .replace(/MMM/g, 'Mon')
            .replace(/MM/g, 'MM')
            .replace(/dd/gi, 'DD')
            .replace(/HH/g, 'HH24')
            .replace(/mm/g, 'MI')
            .replace(/ss/gi, 'SS');
        return `TO_CHAR(${col.trim()}, '${pgFmt}')`;
    });

    // NEWID() -> gen_random_uuid()
    pg = pg.replace(/\bNEWID\s*\(\)/gi, 'gen_random_uuid()');

    // STUFF(str, start, len, replace) -> OVERLAY(str PLACING replace FROM start FOR len)
    // Skip complex STUFF, just leave as-is (rare)

    // SQUARE BRACKET identifiers [col] -> "col"
    pg = pg.replace(/\[([\w\s]+)\]/g, (_, name) => `"${name}"`);

    return pg;
}

class RequestBuilder {
    constructor() {
        this._params = {}; // name (lowercase) -> value
    }

    input(name, typeOrValue, value) {
        // .input('name', sql.Type, value)  OR  .input('name', value)
        const actualValue = arguments.length >= 3 ? value : typeOrValue;
        this._params[name.toLowerCase()] = actualValue !== undefined ? actualValue : null;
        return this;
    }

    async query(rawSql) {
        try {
            let pgSql = transformSQL(rawSql);

            // Handle SELECT_TOP_N -> LIMIT N
            let limitValue = null;
            pgSql = pgSql.replace(/SELECT_TOP_(\d+)\s+/g, (_, n) => {
                limitValue = parseInt(n);
                return 'SELECT ';
            });

            // Replace @paramName with $1, $2, ... (in order of appearance)
            const paramValues = [];
            const paramIndex = {};
            let counter = 1;

            pgSql = pgSql.replace(/@(\w+)/g, (match, name) => {
                const lower = name.toLowerCase();
                const val = this._params[lower];
                if (!(lower in paramIndex)) {
                    paramIndex[lower] = counter++;
                    paramValues.push(val !== undefined ? val : null);
                }
                return `$${paramIndex[lower]}`;
            });

            // Append LIMIT if SELECT TOP was used
            if (limitValue !== null) {
                pgSql = pgSql.trimEnd().replace(/;?\s*$/, '') + ` LIMIT ${limitValue}`;
            }

            const result = await pgPool.query(pgSql, paramValues);

            // Return mssql-style result object
            const recordset = result.rows.map(caseInsensitiveRow);
            recordset.toTable = () => recordset; // sometimes used
            return {
                recordset,
                recordsets: [recordset],
                rowsAffected: [result.rowCount],
            };
        } catch (err) {
            console.error('[db-adapter] Query error:', err.message);
            console.error('[db-adapter] SQL was:', rawSql.substring(0, 300));
            throw err;
        }
    }
}

// PostgreSQL Transaction wrapper (mimics mssql Transaction)
class PgTransaction {
    constructor(_pool) {
        this._client = null;
    }
    async begin() {
        this._client = await pgPool.connect();
        await this._client.query('BEGIN');
    }
    async commit() {
        if (this._client) {
            await this._client.query('COMMIT');
            this._client.release();
            this._client = null;
        }
    }
    async rollback() {
        if (this._client) {
            try { await this._client.query('ROLLBACK'); } catch(e) {}
            this._client.release();
            this._client = null;
        }
    }
    request() {
        return new RequestBuilder(this._client);
    }
}

// Update RequestBuilder to support per-client queries (for transactions)
RequestBuilder.prototype._txClient = null;

// Fake pool that mimics mssql pool
const fakePool = {
    request: () => new RequestBuilder(),
};

// Fake sql.connect that always returns fakePool
async function connect(_config) {
    return fakePool;
}

// Type factory - returns a string but also callable as a function (for sql.NVarChar(50))
function makeType(name) {
    const fn = function(_len) { return name; };
    fn.toString = () => name;
    fn.valueOf = () => name;
    return fn;
}

// Fake sql export - type placeholders (values don't matter, just for .input() calls)
const sql = {
    connect,
    // sql.query(rawSql) - direct query without params (MSSQL compat)
    query: async (rawSql) => {
        try {
            const pgSql = transformSQL(rawSql);
            const result = await pgPool.query(pgSql);
            const recordset = result.rows.map(caseInsensitiveRow);
            recordset.toTable = () => recordset;
            return { recordset, recordsets: [recordset], rowsAffected: [result.rowCount] };
        } catch (err) {
            console.error('[db-adapter] sql.query error:', err.message);
            console.error('[db-adapter] SQL was:', rawSql.substring(0, 300));
            throw err;
        }
    },
    Request: class MssqlRequest extends RequestBuilder {
        constructor(txOrPool) {
            super();
            // If given a PgTransaction, use its client
            if (txOrPool instanceof PgTransaction) {
                this._txClient = txOrPool._client;
            }
        }
        async query(rawSql) {
            if (this._txClient) {
                // Override pgPool.query with tx client
                const origQuery = pgPool.query.bind(pgPool);
                try {
                    let pgSql = transformSQL(rawSql);
                    let limitValue = null;
                    pgSql = pgSql.replace(/SELECT_TOP_(\d+)\s+/g, (_, n) => {
                        limitValue = parseInt(n);
                        return 'SELECT ';
                    });
                    const paramValues = [];
                    const paramIndex = {};
                    let counter = 1;
                    pgSql = pgSql.replace(/@(\w+)/g, (match, name) => {
                        const lower = name.toLowerCase();
                        const val = this._params[lower];
                        if (!(lower in paramIndex)) {
                            paramIndex[lower] = counter++;
                            paramValues.push(val !== undefined ? val : null);
                        }
                        return `$${paramIndex[lower]}`;
                    });
                    if (limitValue !== null) {
                        pgSql = pgSql.trimEnd().replace(/;?\s*$/, '') + ` LIMIT ${limitValue}`;
                    }
                    const result = await this._txClient.query(pgSql, paramValues);
                    const recordset = result.rows.map(caseInsensitiveRow);
                    recordset.toTable = () => recordset;
                    return { recordset, recordsets: [recordset], rowsAffected: [result.rowCount] };
                } catch (err) {
                    console.error('[db-adapter] TX Query error:', err.message);
                    console.error('[db-adapter] SQL was:', rawSql.substring(0, 300));
                    throw err;
                }
            }
            return super.query(rawSql);
        }
    },
    Transaction: PgTransaction,
    NVarChar: makeType('varchar'),
    VarChar: makeType('varchar'),
    NChar: makeType('char'),
    Char: makeType('char'),
    Int: makeType('integer'),
    BigInt: makeType('bigint'),
    SmallInt: makeType('smallint'),
    TinyInt: makeType('smallint'),
    Float: makeType('float'),
    Real: makeType('float'),
    Decimal: makeType('decimal'),
    Numeric: makeType('decimal'),
    Money: makeType('decimal'),
    Bit: makeType('boolean'),
    Date: makeType('date'),
    DateTime: makeType('timestamp'),
    DateTime2: makeType('timestamp'),
    SmallDateTime: makeType('timestamp'),
    Time: makeType('time'),
    UniqueIdentifier: makeType('uuid'),
    Text: makeType('text'),
    NText: makeType('text'),
    Binary: makeType('bytea'),
    VarBinary: makeType('bytea'),
    Image: makeType('bytea'),
    Xml: makeType('text'),
    MAX: makeType('max'),
};

// poolPromise replacement - resolves to fakePool
const poolPromise = Promise.resolve(fakePool);

// initDbConnection - just test connection
const initDbConnection = async () => {
    try {
        await pgPool.query('SELECT 1');
        console.log('Connected to PostgreSQL (supplyappdb @ 127.0.0.1:5433)');
    } catch (err) {
        console.error('PostgreSQL connection failed:', err.message);
    }
};

module.exports = { sql, poolPromise, initDbConnection, pgPool };
