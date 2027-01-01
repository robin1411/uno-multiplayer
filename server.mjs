// src/server-entry.ts
import { createServer } from "node:http";
import { gzipSync } from "node:zlib";
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname, extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";
import { DatabaseSync } from "node:sqlite";

// ../../ts-spaces/uno-multiplayer/node_modules/drizzle-orm/entity.js
var entityKind = Symbol.for("drizzle:entityKind");
var hasOwnEntityKind = Symbol.for("drizzle:hasOwnEntityKind");
function is(value, type) {
  if (!value || typeof value !== "object") {
    return false;
  }
  if (value instanceof type) {
    return true;
  }
  if (!Object.prototype.hasOwnProperty.call(type, entityKind)) {
    throw new Error(`Class "${type.name ?? "<unknown>"}" doesn't look like a Drizzle entity. If this is incorrect and the class is provided by Drizzle, please report this as a bug.`);
  }
  let cls = Object.getPrototypeOf(value).constructor;
  if (cls) {
    while (cls) {
      if (entityKind in cls && cls[entityKind] === type[entityKind]) {
        return true;
      }
      cls = Object.getPrototypeOf(cls);
    }
  }
  return false;
}

// ../../ts-spaces/uno-multiplayer/node_modules/drizzle-orm/logger.js
class ConsoleLogWriter {
  static [entityKind] = "ConsoleLogWriter";
  write(message) {
    console.log(message);
  }
}

class DefaultLogger {
  static [entityKind] = "DefaultLogger";
  writer;
  constructor(config) {
    this.writer = config?.writer ?? new ConsoleLogWriter;
  }
  logQuery(query, params) {
    const stringifiedParams = params.map((p) => {
      try {
        return JSON.stringify(p);
      } catch {
        return String(p);
      }
    });
    const paramsStr = stringifiedParams.length ? ` -- params: [${stringifiedParams.join(", ")}]` : "";
    this.writer.write(`Query: ${query}${paramsStr}`);
  }
}

class NoopLogger {
  static [entityKind] = "NoopLogger";
  logQuery() {}
}

// ../../ts-spaces/uno-multiplayer/node_modules/drizzle-orm/table.utils.js
var TableName = Symbol.for("drizzle:Name");

// ../../ts-spaces/uno-multiplayer/node_modules/drizzle-orm/table.js
var Schema = Symbol.for("drizzle:Schema");
var Columns = Symbol.for("drizzle:Columns");
var ExtraConfigColumns = Symbol.for("drizzle:ExtraConfigColumns");
var OriginalName = Symbol.for("drizzle:OriginalName");
var BaseName = Symbol.for("drizzle:BaseName");
var IsAlias = Symbol.for("drizzle:IsAlias");
var ExtraConfigBuilder = Symbol.for("drizzle:ExtraConfigBuilder");
var IsDrizzleTable = Symbol.for("drizzle:IsDrizzleTable");

class Table {
  static [entityKind] = "Table";
  static Symbol = {
    Name: TableName,
    Schema,
    OriginalName,
    Columns,
    ExtraConfigColumns,
    BaseName,
    IsAlias,
    ExtraConfigBuilder
  };
  [TableName];
  [OriginalName];
  [Schema];
  [Columns];
  [ExtraConfigColumns];
  [BaseName];
  [IsAlias] = false;
  [IsDrizzleTable] = true;
  [ExtraConfigBuilder] = undefined;
  constructor(name, schema, baseName) {
    this[TableName] = this[OriginalName] = name;
    this[Schema] = schema;
    this[BaseName] = baseName;
  }
}
function getTableName(table) {
  return table[TableName];
}
function getTableUniqueName(table) {
  return `${table[Schema] ?? "public"}.${table[TableName]}`;
}

// ../../ts-spaces/uno-multiplayer/node_modules/drizzle-orm/column.js
class Column {
  constructor(table, config) {
    this.table = table;
    this.config = config;
    this.name = config.name;
    this.keyAsName = config.keyAsName;
    this.notNull = config.notNull;
    this.default = config.default;
    this.defaultFn = config.defaultFn;
    this.onUpdateFn = config.onUpdateFn;
    this.hasDefault = config.hasDefault;
    this.primary = config.primaryKey;
    this.isUnique = config.isUnique;
    this.uniqueName = config.uniqueName;
    this.uniqueType = config.uniqueType;
    this.dataType = config.dataType;
    this.columnType = config.columnType;
    this.generated = config.generated;
    this.generatedIdentity = config.generatedIdentity;
  }
  static [entityKind] = "Column";
  name;
  keyAsName;
  primary;
  notNull;
  default;
  defaultFn;
  onUpdateFn;
  hasDefault;
  isUnique;
  uniqueName;
  uniqueType;
  dataType;
  columnType;
  enumValues = undefined;
  generated = undefined;
  generatedIdentity = undefined;
  config;
  mapFromDriverValue(value) {
    return value;
  }
  mapToDriverValue(value) {
    return value;
  }
  shouldDisableInsert() {
    return this.config.generated !== undefined && this.config.generated.type !== "byDefault";
  }
}

// ../../ts-spaces/uno-multiplayer/node_modules/drizzle-orm/column-builder.js
class ColumnBuilder {
  static [entityKind] = "ColumnBuilder";
  config;
  constructor(name, dataType, columnType) {
    this.config = {
      name,
      keyAsName: name === "",
      notNull: false,
      default: undefined,
      hasDefault: false,
      primaryKey: false,
      isUnique: false,
      uniqueName: undefined,
      uniqueType: undefined,
      dataType,
      columnType,
      generated: undefined
    };
  }
  $type() {
    return this;
  }
  notNull() {
    this.config.notNull = true;
    return this;
  }
  default(value) {
    this.config.default = value;
    this.config.hasDefault = true;
    return this;
  }
  $defaultFn(fn) {
    this.config.defaultFn = fn;
    this.config.hasDefault = true;
    return this;
  }
  $default = this.$defaultFn;
  $onUpdateFn(fn) {
    this.config.onUpdateFn = fn;
    this.config.hasDefault = true;
    return this;
  }
  $onUpdate = this.$onUpdateFn;
  primaryKey() {
    this.config.primaryKey = true;
    this.config.notNull = true;
    return this;
  }
  setName(name) {
    if (this.config.name !== "")
      return;
    this.config.name = name;
  }
}

// ../../ts-spaces/uno-multiplayer/node_modules/drizzle-orm/tracing-utils.js
function iife(fn, ...args) {
  return fn(...args);
}

// ../../ts-spaces/uno-multiplayer/node_modules/drizzle-orm/pg-core/columns/enum.js
var isPgEnumSym = Symbol.for("drizzle:isPgEnum");
function isPgEnum(obj) {
  return !!obj && typeof obj === "function" && isPgEnumSym in obj && obj[isPgEnumSym] === true;
}

// ../../ts-spaces/uno-multiplayer/node_modules/drizzle-orm/subquery.js
class Subquery {
  static [entityKind] = "Subquery";
  constructor(sql, fields, alias, isWith = false, usedTables = []) {
    this._ = {
      brand: "Subquery",
      sql,
      selectedFields: fields,
      alias,
      isWith,
      usedTables
    };
  }
}

class WithSubquery extends Subquery {
  static [entityKind] = "WithSubquery";
}

// ../../ts-spaces/uno-multiplayer/node_modules/drizzle-orm/version.js
var version = "0.45.2";

// ../../ts-spaces/uno-multiplayer/node_modules/drizzle-orm/tracing.js
var otel;
var rawTracer;
var tracer = {
  startActiveSpan(name, fn) {
    if (!otel) {
      return fn();
    }
    if (!rawTracer) {
      rawTracer = otel.trace.getTracer("drizzle-orm", version);
    }
    return iife((otel2, rawTracer2) => rawTracer2.startActiveSpan(name, (span) => {
      try {
        return fn(span);
      } catch (e) {
        span.setStatus({
          code: otel2.SpanStatusCode.ERROR,
          message: e instanceof Error ? e.message : "Unknown error"
        });
        throw e;
      } finally {
        span.end();
      }
    }), otel, rawTracer);
  }
};

// ../../ts-spaces/uno-multiplayer/node_modules/drizzle-orm/view-common.js
var ViewBaseConfig = Symbol.for("drizzle:ViewBaseConfig");

// ../../ts-spaces/uno-multiplayer/node_modules/drizzle-orm/sql/sql.js
function isSQLWrapper(value) {
  return value !== null && value !== undefined && typeof value.getSQL === "function";
}
function mergeQueries(queries) {
  const result = { sql: "", params: [] };
  for (const query of queries) {
    result.sql += query.sql;
    result.params.push(...query.params);
    if (query.typings?.length) {
      if (!result.typings) {
        result.typings = [];
      }
      result.typings.push(...query.typings);
    }
  }
  return result;
}

class StringChunk {
  static [entityKind] = "StringChunk";
  value;
  constructor(value) {
    this.value = Array.isArray(value) ? value : [value];
  }
  getSQL() {
    return new SQL([this]);
  }
}

class SQL {
  constructor(queryChunks) {
    this.queryChunks = queryChunks;
    for (const chunk of queryChunks) {
      if (is(chunk, Table)) {
        const schemaName = chunk[Table.Symbol.Schema];
        this.usedTables.push(schemaName === undefined ? chunk[Table.Symbol.Name] : schemaName + "." + chunk[Table.Symbol.Name]);
      }
    }
  }
  static [entityKind] = "SQL";
  decoder = noopDecoder;
  shouldInlineParams = false;
  usedTables = [];
  append(query) {
    this.queryChunks.push(...query.queryChunks);
    return this;
  }
  toQuery(config) {
    return tracer.startActiveSpan("drizzle.buildSQL", (span) => {
      const query = this.buildQueryFromSourceParams(this.queryChunks, config);
      span?.setAttributes({
        "drizzle.query.text": query.sql,
        "drizzle.query.params": JSON.stringify(query.params)
      });
      return query;
    });
  }
  buildQueryFromSourceParams(chunks, _config) {
    const config = Object.assign({}, _config, {
      inlineParams: _config.inlineParams || this.shouldInlineParams,
      paramStartIndex: _config.paramStartIndex || { value: 0 }
    });
    const {
      casing,
      escapeName,
      escapeParam,
      prepareTyping,
      inlineParams,
      paramStartIndex
    } = config;
    return mergeQueries(chunks.map((chunk) => {
      if (is(chunk, StringChunk)) {
        return { sql: chunk.value.join(""), params: [] };
      }
      if (is(chunk, Name)) {
        return { sql: escapeName(chunk.value), params: [] };
      }
      if (chunk === undefined) {
        return { sql: "", params: [] };
      }
      if (Array.isArray(chunk)) {
        const result = [new StringChunk("(")];
        for (const [i, p] of chunk.entries()) {
          result.push(p);
          if (i < chunk.length - 1) {
            result.push(new StringChunk(", "));
          }
        }
        result.push(new StringChunk(")"));
        return this.buildQueryFromSourceParams(result, config);
      }
      if (is(chunk, SQL)) {
        return this.buildQueryFromSourceParams(chunk.queryChunks, {
          ...config,
          inlineParams: inlineParams || chunk.shouldInlineParams
        });
      }
      if (is(chunk, Table)) {
        const schemaName = chunk[Table.Symbol.Schema];
        const tableName = chunk[Table.Symbol.Name];
        return {
          sql: schemaName === undefined || chunk[IsAlias] ? escapeName(tableName) : escapeName(schemaName) + "." + escapeName(tableName),
          params: []
        };
      }
      if (is(chunk, Column)) {
        const columnName = casing.getColumnCasing(chunk);
        if (_config.invokeSource === "indexes") {
          return { sql: escapeName(columnName), params: [] };
        }
        const schemaName = chunk.table[Table.Symbol.Schema];
        return {
          sql: chunk.table[IsAlias] || schemaName === undefined ? escapeName(chunk.table[Table.Symbol.Name]) + "." + escapeName(columnName) : escapeName(schemaName) + "." + escapeName(chunk.table[Table.Symbol.Name]) + "." + escapeName(columnName),
          params: []
        };
      }
      if (is(chunk, View)) {
        const schemaName = chunk[ViewBaseConfig].schema;
        const viewName = chunk[ViewBaseConfig].name;
        return {
          sql: schemaName === undefined || chunk[ViewBaseConfig].isAlias ? escapeName(viewName) : escapeName(schemaName) + "." + escapeName(viewName),
          params: []
        };
      }
      if (is(chunk, Param)) {
        if (is(chunk.value, Placeholder)) {
          return { sql: escapeParam(paramStartIndex.value++, chunk), params: [chunk], typings: ["none"] };
        }
        const mappedValue = chunk.value === null ? null : chunk.encoder.mapToDriverValue(chunk.value);
        if (is(mappedValue, SQL)) {
          return this.buildQueryFromSourceParams([mappedValue], config);
        }
        if (inlineParams) {
          return { sql: this.mapInlineParam(mappedValue, config), params: [] };
        }
        let typings = ["none"];
        if (prepareTyping) {
          typings = [prepareTyping(chunk.encoder)];
        }
        return { sql: escapeParam(paramStartIndex.value++, mappedValue), params: [mappedValue], typings };
      }
      if (is(chunk, Placeholder)) {
        return { sql: escapeParam(paramStartIndex.value++, chunk), params: [chunk], typings: ["none"] };
      }
      if (is(chunk, SQL.Aliased) && chunk.fieldAlias !== undefined) {
        return { sql: escapeName(chunk.fieldAlias), params: [] };
      }
      if (is(chunk, Subquery)) {
        if (chunk._.isWith) {
          return { sql: escapeName(chunk._.alias), params: [] };
        }
        return this.buildQueryFromSourceParams([
          new StringChunk("("),
          chunk._.sql,
          new StringChunk(") "),
          new Name(chunk._.alias)
        ], config);
      }
      if (isPgEnum(chunk)) {
        if (chunk.schema) {
          return { sql: escapeName(chunk.schema) + "." + escapeName(chunk.enumName), params: [] };
        }
        return { sql: escapeName(chunk.enumName), params: [] };
      }
      if (isSQLWrapper(chunk)) {
        if (chunk.shouldOmitSQLParens?.()) {
          return this.buildQueryFromSourceParams([chunk.getSQL()], config);
        }
        return this.buildQueryFromSourceParams([
          new StringChunk("("),
          chunk.getSQL(),
          new StringChunk(")")
        ], config);
      }
      if (inlineParams) {
        return { sql: this.mapInlineParam(chunk, config), params: [] };
      }
      return { sql: escapeParam(paramStartIndex.value++, chunk), params: [chunk], typings: ["none"] };
    }));
  }
  mapInlineParam(chunk, { escapeString }) {
    if (chunk === null) {
      return "null";
    }
    if (typeof chunk === "number" || typeof chunk === "boolean") {
      return chunk.toString();
    }
    if (typeof chunk === "string") {
      return escapeString(chunk);
    }
    if (typeof chunk === "object") {
      const mappedValueAsString = chunk.toString();
      if (mappedValueAsString === "[object Object]") {
        return escapeString(JSON.stringify(chunk));
      }
      return escapeString(mappedValueAsString);
    }
    throw new Error("Unexpected param value: " + chunk);
  }
  getSQL() {
    return this;
  }
  as(alias) {
    if (alias === undefined) {
      return this;
    }
    return new SQL.Aliased(this, alias);
  }
  mapWith(decoder) {
    this.decoder = typeof decoder === "function" ? { mapFromDriverValue: decoder } : decoder;
    return this;
  }
  inlineParams() {
    this.shouldInlineParams = true;
    return this;
  }
  if(condition) {
    return condition ? this : undefined;
  }
}

class Name {
  constructor(value) {
    this.value = value;
  }
  static [entityKind] = "Name";
  brand;
  getSQL() {
    return new SQL([this]);
  }
}
function isDriverValueEncoder(value) {
  return typeof value === "object" && value !== null && "mapToDriverValue" in value && typeof value.mapToDriverValue === "function";
}
var noopDecoder = {
  mapFromDriverValue: (value) => value
};
var noopEncoder = {
  mapToDriverValue: (value) => value
};
var noopMapper = {
  ...noopDecoder,
  ...noopEncoder
};

class Param {
  constructor(value, encoder = noopEncoder) {
    this.value = value;
    this.encoder = encoder;
  }
  static [entityKind] = "Param";
  brand;
  getSQL() {
    return new SQL([this]);
  }
}
function sql(strings, ...params) {
  const queryChunks = [];
  if (params.length > 0 || strings.length > 0 && strings[0] !== "") {
    queryChunks.push(new StringChunk(strings[0]));
  }
  for (const [paramIndex, param2] of params.entries()) {
    queryChunks.push(param2, new StringChunk(strings[paramIndex + 1]));
  }
  return new SQL(queryChunks);
}
((sql2) => {
  function empty() {
    return new SQL([]);
  }
  sql2.empty = empty;
  function fromList(list) {
    return new SQL(list);
  }
  sql2.fromList = fromList;
  function raw(str) {
    return new SQL([new StringChunk(str)]);
  }
  sql2.raw = raw;
  function join(chunks, separator) {
    const result = [];
    for (const [i, chunk] of chunks.entries()) {
      if (i > 0 && separator !== undefined) {
        result.push(separator);
      }
      result.push(chunk);
    }
    return new SQL(result);
  }
  sql2.join = join;
  function identifier(value) {
    return new Name(value);
  }
  sql2.identifier = identifier;
  function placeholder2(name2) {
    return new Placeholder(name2);
  }
  sql2.placeholder = placeholder2;
  function param2(value, encoder) {
    return new Param(value, encoder);
  }
  sql2.param = param2;
})(sql || (sql = {}));
((SQL2) => {

  class Aliased {
    constructor(sql2, fieldAlias) {
      this.sql = sql2;
      this.fieldAlias = fieldAlias;
    }
    static [entityKind] = "SQL.Aliased";
    isSelectionField = false;
    getSQL() {
      return this.sql;
    }
    clone() {
      return new Aliased(this.sql, this.fieldAlias);
    }
  }
  SQL2.Aliased = Aliased;
})(SQL || (SQL = {}));

class Placeholder {
  constructor(name2) {
    this.name = name2;
  }
  static [entityKind] = "Placeholder";
  getSQL() {
    return new SQL([this]);
  }
}
function fillPlaceholders(params, values) {
  return params.map((p) => {
    if (is(p, Placeholder)) {
      if (!(p.name in values)) {
        throw new Error(`No value for placeholder "${p.name}" was provided`);
      }
      return values[p.name];
    }
    if (is(p, Param) && is(p.value, Placeholder)) {
      if (!(p.value.name in values)) {
        throw new Error(`No value for placeholder "${p.value.name}" was provided`);
      }
      return p.encoder.mapToDriverValue(values[p.value.name]);
    }
    return p;
  });
}
var IsDrizzleView = Symbol.for("drizzle:IsDrizzleView");

class View {
  static [entityKind] = "View";
  [ViewBaseConfig];
  [IsDrizzleView] = true;
  constructor({ name: name2, schema, selectedFields, query }) {
    this[ViewBaseConfig] = {
      name: name2,
      originalName: name2,
      schema,
      selectedFields,
      query,
      isExisting: !query,
      isAlias: false
    };
  }
  getSQL() {
    return new SQL([this]);
  }
}
Column.prototype.getSQL = function() {
  return new SQL([this]);
};
Table.prototype.getSQL = function() {
  return new SQL([this]);
};
Subquery.prototype.getSQL = function() {
  return new SQL([this]);
};

// ../../ts-spaces/uno-multiplayer/node_modules/drizzle-orm/utils.js
function mapResultRow(columns, row, joinsNotNullableMap) {
  const nullifyMap = {};
  const result = columns.reduce((result2, { path, field }, columnIndex) => {
    let decoder;
    if (is(field, Column)) {
      decoder = field;
    } else if (is(field, SQL)) {
      decoder = field.decoder;
    } else if (is(field, Subquery)) {
      decoder = field._.sql.decoder;
    } else {
      decoder = field.sql.decoder;
    }
    let node = result2;
    for (const [pathChunkIndex, pathChunk] of path.entries()) {
      if (pathChunkIndex < path.length - 1) {
        if (!(pathChunk in node)) {
          node[pathChunk] = {};
        }
        node = node[pathChunk];
      } else {
        const rawValue = row[columnIndex];
        const value = node[pathChunk] = rawValue === null ? null : decoder.mapFromDriverValue(rawValue);
        if (joinsNotNullableMap && is(field, Column) && path.length === 2) {
          const objectName = path[0];
          if (!(objectName in nullifyMap)) {
            nullifyMap[objectName] = value === null ? getTableName(field.table) : false;
          } else if (typeof nullifyMap[objectName] === "string" && nullifyMap[objectName] !== getTableName(field.table)) {
            nullifyMap[objectName] = false;
          }
        }
      }
    }
    return result2;
  }, {});
  if (joinsNotNullableMap && Object.keys(nullifyMap).length > 0) {
    for (const [objectName, tableName] of Object.entries(nullifyMap)) {
      if (typeof tableName === "string" && !joinsNotNullableMap[tableName]) {
        result[objectName] = null;
      }
    }
  }
  return result;
}
function orderSelectedFields(fields, pathPrefix) {
  return Object.entries(fields).reduce((result, [name, field]) => {
    if (typeof name !== "string") {
      return result;
    }
    const newPath = pathPrefix ? [...pathPrefix, name] : [name];
    if (is(field, Column) || is(field, SQL) || is(field, SQL.Aliased) || is(field, Subquery)) {
      result.push({ path: newPath, field });
    } else if (is(field, Table)) {
      result.push(...orderSelectedFields(field[Table.Symbol.Columns], newPath));
    } else {
      result.push(...orderSelectedFields(field, newPath));
    }
    return result;
  }, []);
}
function haveSameKeys(left, right) {
  const leftKeys = Object.keys(left);
  const rightKeys = Object.keys(right);
  if (leftKeys.length !== rightKeys.length) {
    return false;
  }
  for (const [index, key] of leftKeys.entries()) {
    if (key !== rightKeys[index]) {
      return false;
    }
  }
  return true;
}
function mapUpdateSet(table, values) {
  const entries = Object.entries(values).filter(([, value]) => value !== undefined).map(([key, value]) => {
    if (is(value, SQL) || is(value, Column)) {
      return [key, value];
    } else {
      return [key, new Param(value, table[Table.Symbol.Columns][key])];
    }
  });
  if (entries.length === 0) {
    throw new Error("No values to set");
  }
  return Object.fromEntries(entries);
}
function applyMixins(baseClass, extendedClasses) {
  for (const extendedClass of extendedClasses) {
    for (const name of Object.getOwnPropertyNames(extendedClass.prototype)) {
      if (name === "constructor")
        continue;
      Object.defineProperty(baseClass.prototype, name, Object.getOwnPropertyDescriptor(extendedClass.prototype, name) || /* @__PURE__ */ Object.create(null));
    }
  }
}
function getTableColumns(table) {
  return table[Table.Symbol.Columns];
}
function getTableLikeName(table) {
  return is(table, Subquery) ? table._.alias : is(table, View) ? table[ViewBaseConfig].name : is(table, SQL) ? undefined : table[Table.Symbol.IsAlias] ? table[Table.Symbol.Name] : table[Table.Symbol.BaseName];
}
function getColumnNameAndConfig(a, b) {
  return {
    name: typeof a === "string" && a.length > 0 ? a : "",
    config: typeof a === "object" ? a : b
  };
}
var textDecoder = typeof TextDecoder === "undefined" ? null : new TextDecoder;

// ../../ts-spaces/uno-multiplayer/node_modules/drizzle-orm/pg-core/table.js
var InlineForeignKeys = Symbol.for("drizzle:PgInlineForeignKeys");
var EnableRLS = Symbol.for("drizzle:EnableRLS");

class PgTable extends Table {
  static [entityKind] = "PgTable";
  static Symbol = Object.assign({}, Table.Symbol, {
    InlineForeignKeys,
    EnableRLS
  });
  [InlineForeignKeys] = [];
  [EnableRLS] = false;
  [Table.Symbol.ExtraConfigBuilder] = undefined;
  [Table.Symbol.ExtraConfigColumns] = {};
}

// ../../ts-spaces/uno-multiplayer/node_modules/drizzle-orm/pg-core/primary-keys.js
class PrimaryKeyBuilder {
  static [entityKind] = "PgPrimaryKeyBuilder";
  columns;
  name;
  constructor(columns, name) {
    this.columns = columns;
    this.name = name;
  }
  build(table) {
    return new PrimaryKey(table, this.columns, this.name);
  }
}

class PrimaryKey {
  constructor(table, columns, name) {
    this.table = table;
    this.columns = columns;
    this.name = name;
  }
  static [entityKind] = "PgPrimaryKey";
  columns;
  name;
  getName() {
    return this.name ?? `${this.table[PgTable.Symbol.Name]}_${this.columns.map((column) => column.name).join("_")}_pk`;
  }
}

// ../../ts-spaces/uno-multiplayer/node_modules/drizzle-orm/sql/expressions/conditions.js
function bindIfParam(value, column) {
  if (isDriverValueEncoder(column) && !isSQLWrapper(value) && !is(value, Param) && !is(value, Placeholder) && !is(value, Column) && !is(value, Table) && !is(value, View)) {
    return new Param(value, column);
  }
  return value;
}
var eq = (left, right) => {
  return sql`${left} = ${bindIfParam(right, left)}`;
};
var ne = (left, right) => {
  return sql`${left} <> ${bindIfParam(right, left)}`;
};
function and(...unfilteredConditions) {
  const conditions = unfilteredConditions.filter((c) => c !== undefined);
  if (conditions.length === 0) {
    return;
  }
  if (conditions.length === 1) {
    return new SQL(conditions);
  }
  return new SQL([
    new StringChunk("("),
    sql.join(conditions, new StringChunk(" and ")),
    new StringChunk(")")
  ]);
}
function or(...unfilteredConditions) {
  const conditions = unfilteredConditions.filter((c) => c !== undefined);
  if (conditions.length === 0) {
    return;
  }
  if (conditions.length === 1) {
    return new SQL(conditions);
  }
  return new SQL([
    new StringChunk("("),
    sql.join(conditions, new StringChunk(" or ")),
    new StringChunk(")")
  ]);
}
function not(condition) {
  return sql`not ${condition}`;
}
var gt = (left, right) => {
  return sql`${left} > ${bindIfParam(right, left)}`;
};
var gte = (left, right) => {
  return sql`${left} >= ${bindIfParam(right, left)}`;
};
var lt = (left, right) => {
  return sql`${left} < ${bindIfParam(right, left)}`;
};
var lte = (left, right) => {
  return sql`${left} <= ${bindIfParam(right, left)}`;
};
function inArray(column, values) {
  if (Array.isArray(values)) {
    if (values.length === 0) {
      return sql`false`;
    }
    return sql`${column} in ${values.map((v) => bindIfParam(v, column))}`;
  }
  return sql`${column} in ${bindIfParam(values, column)}`;
}
function notInArray(column, values) {
  if (Array.isArray(values)) {
    if (values.length === 0) {
      return sql`true`;
    }
    return sql`${column} not in ${values.map((v) => bindIfParam(v, column))}`;
  }
  return sql`${column} not in ${bindIfParam(values, column)}`;
}
function isNull(value) {
  return sql`${value} is null`;
}
function isNotNull(value) {
  return sql`${value} is not null`;
}
function exists(subquery) {
  return sql`exists ${subquery}`;
}
function notExists(subquery) {
  return sql`not exists ${subquery}`;
}
function between(column, min, max) {
  return sql`${column} between ${bindIfParam(min, column)} and ${bindIfParam(max, column)}`;
}
function notBetween(column, min, max) {
  return sql`${column} not between ${bindIfParam(min, column)} and ${bindIfParam(max, column)}`;
}
function like(column, value) {
  return sql`${column} like ${value}`;
}
function notLike(column, value) {
  return sql`${column} not like ${value}`;
}
function ilike(column, value) {
  return sql`${column} ilike ${value}`;
}
function notIlike(column, value) {
  return sql`${column} not ilike ${value}`;
}

// ../../ts-spaces/uno-multiplayer/node_modules/drizzle-orm/sql/expressions/select.js
function asc(column) {
  return sql`${column} asc`;
}
function desc(column) {
  return sql`${column} desc`;
}

// ../../ts-spaces/uno-multiplayer/node_modules/drizzle-orm/relations.js
class Relation {
  constructor(sourceTable, referencedTable, relationName) {
    this.sourceTable = sourceTable;
    this.referencedTable = referencedTable;
    this.relationName = relationName;
    this.referencedTableName = referencedTable[Table.Symbol.Name];
  }
  static [entityKind] = "Relation";
  referencedTableName;
  fieldName;
}

class Relations {
  constructor(table, config) {
    this.table = table;
    this.config = config;
  }
  static [entityKind] = "Relations";
}

class One extends Relation {
  constructor(sourceTable, referencedTable, config, isNullable) {
    super(sourceTable, referencedTable, config?.relationName);
    this.config = config;
    this.isNullable = isNullable;
  }
  static [entityKind] = "One";
  withFieldName(fieldName) {
    const relation = new One(this.sourceTable, this.referencedTable, this.config, this.isNullable);
    relation.fieldName = fieldName;
    return relation;
  }
}

class Many extends Relation {
  constructor(sourceTable, referencedTable, config) {
    super(sourceTable, referencedTable, config?.relationName);
    this.config = config;
  }
  static [entityKind] = "Many";
  withFieldName(fieldName) {
    const relation = new Many(this.sourceTable, this.referencedTable, this.config);
    relation.fieldName = fieldName;
    return relation;
  }
}
function getOperators() {
  return {
    and,
    between,
    eq,
    exists,
    gt,
    gte,
    ilike,
    inArray,
    isNull,
    isNotNull,
    like,
    lt,
    lte,
    ne,
    not,
    notBetween,
    notExists,
    notLike,
    notIlike,
    notInArray,
    or,
    sql
  };
}
function getOrderByOperators() {
  return {
    sql,
    asc,
    desc
  };
}
function extractTablesRelationalConfig(schema, configHelpers) {
  if (Object.keys(schema).length === 1 && "default" in schema && !is(schema["default"], Table)) {
    schema = schema["default"];
  }
  const tableNamesMap = {};
  const relationsBuffer = {};
  const tablesConfig = {};
  for (const [key, value] of Object.entries(schema)) {
    if (is(value, Table)) {
      const dbName = getTableUniqueName(value);
      const bufferedRelations = relationsBuffer[dbName];
      tableNamesMap[dbName] = key;
      tablesConfig[key] = {
        tsName: key,
        dbName: value[Table.Symbol.Name],
        schema: value[Table.Symbol.Schema],
        columns: value[Table.Symbol.Columns],
        relations: bufferedRelations?.relations ?? {},
        primaryKey: bufferedRelations?.primaryKey ?? []
      };
      for (const column of Object.values(value[Table.Symbol.Columns])) {
        if (column.primary) {
          tablesConfig[key].primaryKey.push(column);
        }
      }
      const extraConfig = value[Table.Symbol.ExtraConfigBuilder]?.(value[Table.Symbol.ExtraConfigColumns]);
      if (extraConfig) {
        for (const configEntry of Object.values(extraConfig)) {
          if (is(configEntry, PrimaryKeyBuilder)) {
            tablesConfig[key].primaryKey.push(...configEntry.columns);
          }
        }
      }
    } else if (is(value, Relations)) {
      const dbName = getTableUniqueName(value.table);
      const tableName = tableNamesMap[dbName];
      const relations2 = value.config(configHelpers(value.table));
      let primaryKey;
      for (const [relationName, relation] of Object.entries(relations2)) {
        if (tableName) {
          const tableConfig = tablesConfig[tableName];
          tableConfig.relations[relationName] = relation;
          if (primaryKey) {
            tableConfig.primaryKey.push(...primaryKey);
          }
        } else {
          if (!(dbName in relationsBuffer)) {
            relationsBuffer[dbName] = {
              relations: {},
              primaryKey
            };
          }
          relationsBuffer[dbName].relations[relationName] = relation;
        }
      }
    }
  }
  return { tables: tablesConfig, tableNamesMap };
}
function createOne(sourceTable) {
  return function one(table, config) {
    return new One(sourceTable, table, config, config?.fields.reduce((res, f) => res && f.notNull, true) ?? false);
  };
}
function createMany(sourceTable) {
  return function many(referencedTable, config) {
    return new Many(sourceTable, referencedTable, config);
  };
}
function normalizeRelation(schema, tableNamesMap, relation) {
  if (is(relation, One) && relation.config) {
    return {
      fields: relation.config.fields,
      references: relation.config.references
    };
  }
  const referencedTableTsName = tableNamesMap[getTableUniqueName(relation.referencedTable)];
  if (!referencedTableTsName) {
    throw new Error(`Table "${relation.referencedTable[Table.Symbol.Name]}" not found in schema`);
  }
  const referencedTableConfig = schema[referencedTableTsName];
  if (!referencedTableConfig) {
    throw new Error(`Table "${referencedTableTsName}" not found in schema`);
  }
  const sourceTable = relation.sourceTable;
  const sourceTableTsName = tableNamesMap[getTableUniqueName(sourceTable)];
  if (!sourceTableTsName) {
    throw new Error(`Table "${sourceTable[Table.Symbol.Name]}" not found in schema`);
  }
  const reverseRelations = [];
  for (const referencedTableRelation of Object.values(referencedTableConfig.relations)) {
    if (relation.relationName && relation !== referencedTableRelation && referencedTableRelation.relationName === relation.relationName || !relation.relationName && referencedTableRelation.referencedTable === relation.sourceTable) {
      reverseRelations.push(referencedTableRelation);
    }
  }
  if (reverseRelations.length > 1) {
    throw relation.relationName ? new Error(`There are multiple relations with name "${relation.relationName}" in table "${referencedTableTsName}"`) : new Error(`There are multiple relations between "${referencedTableTsName}" and "${relation.sourceTable[Table.Symbol.Name]}". Please specify relation name`);
  }
  if (reverseRelations[0] && is(reverseRelations[0], One) && reverseRelations[0].config) {
    return {
      fields: reverseRelations[0].config.references,
      references: reverseRelations[0].config.fields
    };
  }
  throw new Error(`There is not enough information to infer relation "${sourceTableTsName}.${relation.fieldName}"`);
}
function createTableRelationsHelpers(sourceTable) {
  return {
    one: createOne(sourceTable),
    many: createMany(sourceTable)
  };
}
function mapRelationalRow(tablesConfig, tableConfig, row, buildQueryResultSelection, mapColumnValue = (value) => value) {
  const result = {};
  for (const [
    selectionItemIndex,
    selectionItem
  ] of buildQueryResultSelection.entries()) {
    if (selectionItem.isJson) {
      const relation = tableConfig.relations[selectionItem.tsKey];
      const rawSubRows = row[selectionItemIndex];
      const subRows = typeof rawSubRows === "string" ? JSON.parse(rawSubRows) : rawSubRows;
      result[selectionItem.tsKey] = is(relation, One) ? subRows && mapRelationalRow(tablesConfig, tablesConfig[selectionItem.relationTableTsKey], subRows, selectionItem.selection, mapColumnValue) : subRows.map((subRow) => mapRelationalRow(tablesConfig, tablesConfig[selectionItem.relationTableTsKey], subRow, selectionItem.selection, mapColumnValue));
    } else {
      const value = mapColumnValue(row[selectionItemIndex]);
      const field = selectionItem.field;
      let decoder;
      if (is(field, Column)) {
        decoder = field;
      } else if (is(field, SQL)) {
        decoder = field.decoder;
      } else {
        decoder = field.sql.decoder;
      }
      result[selectionItem.tsKey] = value === null ? null : decoder.mapFromDriverValue(value);
    }
  }
  return result;
}

// ../../ts-spaces/uno-multiplayer/node_modules/drizzle-orm/alias.js
class ColumnAliasProxyHandler {
  constructor(table) {
    this.table = table;
  }
  static [entityKind] = "ColumnAliasProxyHandler";
  get(columnObj, prop) {
    if (prop === "table") {
      return this.table;
    }
    return columnObj[prop];
  }
}

class TableAliasProxyHandler {
  constructor(alias, replaceOriginalName) {
    this.alias = alias;
    this.replaceOriginalName = replaceOriginalName;
  }
  static [entityKind] = "TableAliasProxyHandler";
  get(target, prop) {
    if (prop === Table.Symbol.IsAlias) {
      return true;
    }
    if (prop === Table.Symbol.Name) {
      return this.alias;
    }
    if (this.replaceOriginalName && prop === Table.Symbol.OriginalName) {
      return this.alias;
    }
    if (prop === ViewBaseConfig) {
      return {
        ...target[ViewBaseConfig],
        name: this.alias,
        isAlias: true
      };
    }
    if (prop === Table.Symbol.Columns) {
      const columns = target[Table.Symbol.Columns];
      if (!columns) {
        return columns;
      }
      const proxiedColumns = {};
      Object.keys(columns).map((key) => {
        proxiedColumns[key] = new Proxy(columns[key], new ColumnAliasProxyHandler(new Proxy(target, this)));
      });
      return proxiedColumns;
    }
    const value = target[prop];
    if (is(value, Column)) {
      return new Proxy(value, new ColumnAliasProxyHandler(new Proxy(target, this)));
    }
    return value;
  }
}
function aliasedTable(table, tableAlias) {
  return new Proxy(table, new TableAliasProxyHandler(tableAlias, false));
}
function aliasedTableColumn(column, tableAlias) {
  return new Proxy(column, new ColumnAliasProxyHandler(new Proxy(column.table, new TableAliasProxyHandler(tableAlias, false))));
}
function mapColumnsInAliasedSQLToAlias(query, alias) {
  return new SQL.Aliased(mapColumnsInSQLToAlias(query.sql, alias), query.fieldAlias);
}
function mapColumnsInSQLToAlias(query, alias) {
  return sql.join(query.queryChunks.map((c) => {
    if (is(c, Column)) {
      return aliasedTableColumn(c, alias);
    }
    if (is(c, SQL)) {
      return mapColumnsInSQLToAlias(c, alias);
    }
    if (is(c, SQL.Aliased)) {
      return mapColumnsInAliasedSQLToAlias(c, alias);
    }
    return c;
  }));
}

// ../../ts-spaces/uno-multiplayer/node_modules/drizzle-orm/selection-proxy.js
class SelectionProxyHandler {
  static [entityKind] = "SelectionProxyHandler";
  config;
  constructor(config) {
    this.config = { ...config };
  }
  get(subquery, prop) {
    if (prop === "_") {
      return {
        ...subquery["_"],
        selectedFields: new Proxy(subquery._.selectedFields, this)
      };
    }
    if (prop === ViewBaseConfig) {
      return {
        ...subquery[ViewBaseConfig],
        selectedFields: new Proxy(subquery[ViewBaseConfig].selectedFields, this)
      };
    }
    if (typeof prop === "symbol") {
      return subquery[prop];
    }
    const columns = is(subquery, Subquery) ? subquery._.selectedFields : is(subquery, View) ? subquery[ViewBaseConfig].selectedFields : subquery;
    const value = columns[prop];
    if (is(value, SQL.Aliased)) {
      if (this.config.sqlAliasedBehavior === "sql" && !value.isSelectionField) {
        return value.sql;
      }
      const newValue = value.clone();
      newValue.isSelectionField = true;
      return newValue;
    }
    if (is(value, SQL)) {
      if (this.config.sqlBehavior === "sql") {
        return value;
      }
      throw new Error(`You tried to reference "${prop}" field from a subquery, which is a raw SQL field, but it doesn't have an alias declared. Please add an alias to the field using ".as('alias')" method.`);
    }
    if (is(value, Column)) {
      if (this.config.alias) {
        return new Proxy(value, new ColumnAliasProxyHandler(new Proxy(value.table, new TableAliasProxyHandler(this.config.alias, this.config.replaceOriginalName ?? false))));
      }
      return value;
    }
    if (typeof value !== "object" || value === null) {
      return value;
    }
    return new Proxy(value, new SelectionProxyHandler(this.config));
  }
}

// ../../ts-spaces/uno-multiplayer/node_modules/drizzle-orm/query-promise.js
class QueryPromise {
  static [entityKind] = "QueryPromise";
  [Symbol.toStringTag] = "QueryPromise";
  catch(onRejected) {
    return this.then(undefined, onRejected);
  }
  finally(onFinally) {
    return this.then((value) => {
      onFinally?.();
      return value;
    }, (reason) => {
      onFinally?.();
      throw reason;
    });
  }
  then(onFulfilled, onRejected) {
    return this.execute().then(onFulfilled, onRejected);
  }
}

// ../../ts-spaces/uno-multiplayer/node_modules/drizzle-orm/sqlite-core/foreign-keys.js
class ForeignKeyBuilder {
  static [entityKind] = "SQLiteForeignKeyBuilder";
  reference;
  _onUpdate;
  _onDelete;
  constructor(config, actions) {
    this.reference = () => {
      const { name, columns, foreignColumns } = config();
      return { name, columns, foreignTable: foreignColumns[0].table, foreignColumns };
    };
    if (actions) {
      this._onUpdate = actions.onUpdate;
      this._onDelete = actions.onDelete;
    }
  }
  onUpdate(action) {
    this._onUpdate = action;
    return this;
  }
  onDelete(action) {
    this._onDelete = action;
    return this;
  }
  build(table) {
    return new ForeignKey(table, this);
  }
}

class ForeignKey {
  constructor(table, builder) {
    this.table = table;
    this.reference = builder.reference;
    this.onUpdate = builder._onUpdate;
    this.onDelete = builder._onDelete;
  }
  static [entityKind] = "SQLiteForeignKey";
  reference;
  onUpdate;
  onDelete;
  getName() {
    const { name, columns, foreignColumns } = this.reference();
    const columnNames = columns.map((column) => column.name);
    const foreignColumnNames = foreignColumns.map((column) => column.name);
    const chunks = [
      this.table[TableName],
      ...columnNames,
      foreignColumns[0].table[TableName],
      ...foreignColumnNames
    ];
    return name ?? `${chunks.join("_")}_fk`;
  }
}

// ../../ts-spaces/uno-multiplayer/node_modules/drizzle-orm/sqlite-core/unique-constraint.js
function uniqueKeyName(table, columns) {
  return `${table[TableName]}_${columns.join("_")}_unique`;
}

// ../../ts-spaces/uno-multiplayer/node_modules/drizzle-orm/sqlite-core/columns/common.js
class SQLiteColumnBuilder extends ColumnBuilder {
  static [entityKind] = "SQLiteColumnBuilder";
  foreignKeyConfigs = [];
  references(ref, actions = {}) {
    this.foreignKeyConfigs.push({ ref, actions });
    return this;
  }
  unique(name) {
    this.config.isUnique = true;
    this.config.uniqueName = name;
    return this;
  }
  generatedAlwaysAs(as, config) {
    this.config.generated = {
      as,
      type: "always",
      mode: config?.mode ?? "virtual"
    };
    return this;
  }
  buildForeignKeys(column, table) {
    return this.foreignKeyConfigs.map(({ ref, actions }) => {
      return ((ref2, actions2) => {
        const builder = new ForeignKeyBuilder(() => {
          const foreignColumn = ref2();
          return { columns: [column], foreignColumns: [foreignColumn] };
        });
        if (actions2.onUpdate) {
          builder.onUpdate(actions2.onUpdate);
        }
        if (actions2.onDelete) {
          builder.onDelete(actions2.onDelete);
        }
        return builder.build(table);
      })(ref, actions);
    });
  }
}

class SQLiteColumn extends Column {
  constructor(table, config) {
    if (!config.uniqueName) {
      config.uniqueName = uniqueKeyName(table, [config.name]);
    }
    super(table, config);
    this.table = table;
  }
  static [entityKind] = "SQLiteColumn";
}

// ../../ts-spaces/uno-multiplayer/node_modules/drizzle-orm/sqlite-core/columns/blob.js
class SQLiteBigIntBuilder extends SQLiteColumnBuilder {
  static [entityKind] = "SQLiteBigIntBuilder";
  constructor(name) {
    super(name, "bigint", "SQLiteBigInt");
  }
  build(table) {
    return new SQLiteBigInt(table, this.config);
  }
}

class SQLiteBigInt extends SQLiteColumn {
  static [entityKind] = "SQLiteBigInt";
  getSQLType() {
    return "blob";
  }
  mapFromDriverValue(value) {
    if (typeof Buffer !== "undefined" && Buffer.from) {
      const buf = Buffer.isBuffer(value) ? value : value instanceof ArrayBuffer ? Buffer.from(value) : value.buffer ? Buffer.from(value.buffer, value.byteOffset, value.byteLength) : Buffer.from(value);
      return BigInt(buf.toString("utf8"));
    }
    return BigInt(textDecoder.decode(value));
  }
  mapToDriverValue(value) {
    return Buffer.from(value.toString());
  }
}

class SQLiteBlobJsonBuilder extends SQLiteColumnBuilder {
  static [entityKind] = "SQLiteBlobJsonBuilder";
  constructor(name) {
    super(name, "json", "SQLiteBlobJson");
  }
  build(table) {
    return new SQLiteBlobJson(table, this.config);
  }
}

class SQLiteBlobJson extends SQLiteColumn {
  static [entityKind] = "SQLiteBlobJson";
  getSQLType() {
    return "blob";
  }
  mapFromDriverValue(value) {
    if (typeof Buffer !== "undefined" && Buffer.from) {
      const buf = Buffer.isBuffer(value) ? value : value instanceof ArrayBuffer ? Buffer.from(value) : value.buffer ? Buffer.from(value.buffer, value.byteOffset, value.byteLength) : Buffer.from(value);
      return JSON.parse(buf.toString("utf8"));
    }
    return JSON.parse(textDecoder.decode(value));
  }
  mapToDriverValue(value) {
    return Buffer.from(JSON.stringify(value));
  }
}

class SQLiteBlobBufferBuilder extends SQLiteColumnBuilder {
  static [entityKind] = "SQLiteBlobBufferBuilder";
  constructor(name) {
    super(name, "buffer", "SQLiteBlobBuffer");
  }
  build(table) {
    return new SQLiteBlobBuffer(table, this.config);
  }
}

class SQLiteBlobBuffer extends SQLiteColumn {
  static [entityKind] = "SQLiteBlobBuffer";
  mapFromDriverValue(value) {
    if (Buffer.isBuffer(value)) {
      return value;
    }
    return Buffer.from(value);
  }
  getSQLType() {
    return "blob";
  }
}
function blob(a, b) {
  const { name, config } = getColumnNameAndConfig(a, b);
  if (config?.mode === "json") {
    return new SQLiteBlobJsonBuilder(name);
  }
  if (config?.mode === "bigint") {
    return new SQLiteBigIntBuilder(name);
  }
  return new SQLiteBlobBufferBuilder(name);
}

// ../../ts-spaces/uno-multiplayer/node_modules/drizzle-orm/sqlite-core/columns/custom.js
class SQLiteCustomColumnBuilder extends SQLiteColumnBuilder {
  static [entityKind] = "SQLiteCustomColumnBuilder";
  constructor(name, fieldConfig, customTypeParams) {
    super(name, "custom", "SQLiteCustomColumn");
    this.config.fieldConfig = fieldConfig;
    this.config.customTypeParams = customTypeParams;
  }
  build(table) {
    return new SQLiteCustomColumn(table, this.config);
  }
}

class SQLiteCustomColumn extends SQLiteColumn {
  static [entityKind] = "SQLiteCustomColumn";
  sqlName;
  mapTo;
  mapFrom;
  constructor(table, config) {
    super(table, config);
    this.sqlName = config.customTypeParams.dataType(config.fieldConfig);
    this.mapTo = config.customTypeParams.toDriver;
    this.mapFrom = config.customTypeParams.fromDriver;
  }
  getSQLType() {
    return this.sqlName;
  }
  mapFromDriverValue(value) {
    return typeof this.mapFrom === "function" ? this.mapFrom(value) : value;
  }
  mapToDriverValue(value) {
    return typeof this.mapTo === "function" ? this.mapTo(value) : value;
  }
}
function customType(customTypeParams) {
  return (a, b) => {
    const { name, config } = getColumnNameAndConfig(a, b);
    return new SQLiteCustomColumnBuilder(name, config, customTypeParams);
  };
}

// ../../ts-spaces/uno-multiplayer/node_modules/drizzle-orm/sqlite-core/columns/integer.js
class SQLiteBaseIntegerBuilder extends SQLiteColumnBuilder {
  static [entityKind] = "SQLiteBaseIntegerBuilder";
  constructor(name, dataType, columnType) {
    super(name, dataType, columnType);
    this.config.autoIncrement = false;
  }
  primaryKey(config) {
    if (config?.autoIncrement) {
      this.config.autoIncrement = true;
    }
    this.config.hasDefault = true;
    return super.primaryKey();
  }
}

class SQLiteBaseInteger extends SQLiteColumn {
  static [entityKind] = "SQLiteBaseInteger";
  autoIncrement = this.config.autoIncrement;
  getSQLType() {
    return "integer";
  }
}

class SQLiteIntegerBuilder extends SQLiteBaseIntegerBuilder {
  static [entityKind] = "SQLiteIntegerBuilder";
  constructor(name) {
    super(name, "number", "SQLiteInteger");
  }
  build(table) {
    return new SQLiteInteger(table, this.config);
  }
}

class SQLiteInteger extends SQLiteBaseInteger {
  static [entityKind] = "SQLiteInteger";
}

class SQLiteTimestampBuilder extends SQLiteBaseIntegerBuilder {
  static [entityKind] = "SQLiteTimestampBuilder";
  constructor(name, mode) {
    super(name, "date", "SQLiteTimestamp");
    this.config.mode = mode;
  }
  defaultNow() {
    return this.default(sql`(cast((julianday('now') - 2440587.5)*86400000 as integer))`);
  }
  build(table) {
    return new SQLiteTimestamp(table, this.config);
  }
}

class SQLiteTimestamp extends SQLiteBaseInteger {
  static [entityKind] = "SQLiteTimestamp";
  mode = this.config.mode;
  mapFromDriverValue(value) {
    if (this.config.mode === "timestamp") {
      return new Date(value * 1000);
    }
    return new Date(value);
  }
  mapToDriverValue(value) {
    const unix = value.getTime();
    if (this.config.mode === "timestamp") {
      return Math.floor(unix / 1000);
    }
    return unix;
  }
}

class SQLiteBooleanBuilder extends SQLiteBaseIntegerBuilder {
  static [entityKind] = "SQLiteBooleanBuilder";
  constructor(name, mode) {
    super(name, "boolean", "SQLiteBoolean");
    this.config.mode = mode;
  }
  build(table) {
    return new SQLiteBoolean(table, this.config);
  }
}

class SQLiteBoolean extends SQLiteBaseInteger {
  static [entityKind] = "SQLiteBoolean";
  mode = this.config.mode;
  mapFromDriverValue(value) {
    return Number(value) === 1;
  }
  mapToDriverValue(value) {
    return value ? 1 : 0;
  }
}
function integer(a, b) {
  const { name, config } = getColumnNameAndConfig(a, b);
  if (config?.mode === "timestamp" || config?.mode === "timestamp_ms") {
    return new SQLiteTimestampBuilder(name, config.mode);
  }
  if (config?.mode === "boolean") {
    return new SQLiteBooleanBuilder(name, config.mode);
  }
  return new SQLiteIntegerBuilder(name);
}

// ../../ts-spaces/uno-multiplayer/node_modules/drizzle-orm/sqlite-core/columns/numeric.js
class SQLiteNumericBuilder extends SQLiteColumnBuilder {
  static [entityKind] = "SQLiteNumericBuilder";
  constructor(name) {
    super(name, "string", "SQLiteNumeric");
  }
  build(table) {
    return new SQLiteNumeric(table, this.config);
  }
}

class SQLiteNumeric extends SQLiteColumn {
  static [entityKind] = "SQLiteNumeric";
  mapFromDriverValue(value) {
    if (typeof value === "string")
      return value;
    return String(value);
  }
  getSQLType() {
    return "numeric";
  }
}

class SQLiteNumericNumberBuilder extends SQLiteColumnBuilder {
  static [entityKind] = "SQLiteNumericNumberBuilder";
  constructor(name) {
    super(name, "number", "SQLiteNumericNumber");
  }
  build(table) {
    return new SQLiteNumericNumber(table, this.config);
  }
}

class SQLiteNumericNumber extends SQLiteColumn {
  static [entityKind] = "SQLiteNumericNumber";
  mapFromDriverValue(value) {
    if (typeof value === "number")
      return value;
    return Number(value);
  }
  mapToDriverValue = String;
  getSQLType() {
    return "numeric";
  }
}

class SQLiteNumericBigIntBuilder extends SQLiteColumnBuilder {
  static [entityKind] = "SQLiteNumericBigIntBuilder";
  constructor(name) {
    super(name, "bigint", "SQLiteNumericBigInt");
  }
  build(table) {
    return new SQLiteNumericBigInt(table, this.config);
  }
}

class SQLiteNumericBigInt extends SQLiteColumn {
  static [entityKind] = "SQLiteNumericBigInt";
  mapFromDriverValue = BigInt;
  mapToDriverValue = String;
  getSQLType() {
    return "numeric";
  }
}
function numeric(a, b) {
  const { name, config } = getColumnNameAndConfig(a, b);
  const mode = config?.mode;
  return mode === "number" ? new SQLiteNumericNumberBuilder(name) : mode === "bigint" ? new SQLiteNumericBigIntBuilder(name) : new SQLiteNumericBuilder(name);
}

// ../../ts-spaces/uno-multiplayer/node_modules/drizzle-orm/sqlite-core/columns/real.js
class SQLiteRealBuilder extends SQLiteColumnBuilder {
  static [entityKind] = "SQLiteRealBuilder";
  constructor(name) {
    super(name, "number", "SQLiteReal");
  }
  build(table) {
    return new SQLiteReal(table, this.config);
  }
}

class SQLiteReal extends SQLiteColumn {
  static [entityKind] = "SQLiteReal";
  getSQLType() {
    return "real";
  }
}
function real(name) {
  return new SQLiteRealBuilder(name ?? "");
}

// ../../ts-spaces/uno-multiplayer/node_modules/drizzle-orm/sqlite-core/columns/text.js
class SQLiteTextBuilder extends SQLiteColumnBuilder {
  static [entityKind] = "SQLiteTextBuilder";
  constructor(name, config) {
    super(name, "string", "SQLiteText");
    this.config.enumValues = config.enum;
    this.config.length = config.length;
  }
  build(table) {
    return new SQLiteText(table, this.config);
  }
}

class SQLiteText extends SQLiteColumn {
  static [entityKind] = "SQLiteText";
  enumValues = this.config.enumValues;
  length = this.config.length;
  constructor(table, config) {
    super(table, config);
  }
  getSQLType() {
    return `text${this.config.length ? `(${this.config.length})` : ""}`;
  }
}

class SQLiteTextJsonBuilder extends SQLiteColumnBuilder {
  static [entityKind] = "SQLiteTextJsonBuilder";
  constructor(name) {
    super(name, "json", "SQLiteTextJson");
  }
  build(table) {
    return new SQLiteTextJson(table, this.config);
  }
}

class SQLiteTextJson extends SQLiteColumn {
  static [entityKind] = "SQLiteTextJson";
  getSQLType() {
    return "text";
  }
  mapFromDriverValue(value) {
    return JSON.parse(value);
  }
  mapToDriverValue(value) {
    return JSON.stringify(value);
  }
}
function text(a, b = {}) {
  const { name, config } = getColumnNameAndConfig(a, b);
  if (config.mode === "json") {
    return new SQLiteTextJsonBuilder(name);
  }
  return new SQLiteTextBuilder(name, config);
}

// ../../ts-spaces/uno-multiplayer/node_modules/drizzle-orm/sqlite-core/columns/all.js
function getSQLiteColumnBuilders() {
  return {
    blob,
    customType,
    integer,
    numeric,
    real,
    text
  };
}

// ../../ts-spaces/uno-multiplayer/node_modules/drizzle-orm/sqlite-core/table.js
var InlineForeignKeys2 = Symbol.for("drizzle:SQLiteInlineForeignKeys");

class SQLiteTable extends Table {
  static [entityKind] = "SQLiteTable";
  static Symbol = Object.assign({}, Table.Symbol, {
    InlineForeignKeys: InlineForeignKeys2
  });
  [Table.Symbol.Columns];
  [InlineForeignKeys2] = [];
  [Table.Symbol.ExtraConfigBuilder] = undefined;
}
function sqliteTableBase(name, columns, extraConfig, schema, baseName = name) {
  const rawTable = new SQLiteTable(name, schema, baseName);
  const parsedColumns = typeof columns === "function" ? columns(getSQLiteColumnBuilders()) : columns;
  const builtColumns = Object.fromEntries(Object.entries(parsedColumns).map(([name2, colBuilderBase]) => {
    const colBuilder = colBuilderBase;
    colBuilder.setName(name2);
    const column = colBuilder.build(rawTable);
    rawTable[InlineForeignKeys2].push(...colBuilder.buildForeignKeys(column, rawTable));
    return [name2, column];
  }));
  const table = Object.assign(rawTable, builtColumns);
  table[Table.Symbol.Columns] = builtColumns;
  table[Table.Symbol.ExtraConfigColumns] = builtColumns;
  if (extraConfig) {
    table[SQLiteTable.Symbol.ExtraConfigBuilder] = extraConfig;
  }
  return table;
}
var sqliteTable = (name, columns, extraConfig) => {
  return sqliteTableBase(name, columns, extraConfig);
};

// ../../ts-spaces/uno-multiplayer/node_modules/drizzle-orm/sqlite-core/primary-keys.js
function primaryKey(...config) {
  if (config[0].columns) {
    return new PrimaryKeyBuilder2(config[0].columns, config[0].name);
  }
  return new PrimaryKeyBuilder2(config);
}

class PrimaryKeyBuilder2 {
  static [entityKind] = "SQLitePrimaryKeyBuilder";
  columns;
  name;
  constructor(columns, name) {
    this.columns = columns;
    this.name = name;
  }
  build(table) {
    return new PrimaryKey2(table, this.columns, this.name);
  }
}

class PrimaryKey2 {
  constructor(table, columns, name) {
    this.table = table;
    this.columns = columns;
    this.name = name;
  }
  static [entityKind] = "SQLitePrimaryKey";
  columns;
  name;
  getName() {
    return this.name ?? `${this.table[SQLiteTable.Symbol.Name]}_${this.columns.map((column) => column.name).join("_")}_pk`;
  }
}

// ../../ts-spaces/uno-multiplayer/node_modules/drizzle-orm/sqlite-core/utils.js
function extractUsedTable(table) {
  if (is(table, SQLiteTable)) {
    return [`${table[Table.Symbol.BaseName]}`];
  }
  if (is(table, Subquery)) {
    return table._.usedTables ?? [];
  }
  if (is(table, SQL)) {
    return table.usedTables ?? [];
  }
  return [];
}

// ../../ts-spaces/uno-multiplayer/node_modules/drizzle-orm/sqlite-core/query-builders/delete.js
class SQLiteDeleteBase extends QueryPromise {
  constructor(table, session, dialect, withList) {
    super();
    this.table = table;
    this.session = session;
    this.dialect = dialect;
    this.config = { table, withList };
  }
  static [entityKind] = "SQLiteDelete";
  config;
  where(where) {
    this.config.where = where;
    return this;
  }
  orderBy(...columns) {
    if (typeof columns[0] === "function") {
      const orderBy = columns[0](new Proxy(this.config.table[Table.Symbol.Columns], new SelectionProxyHandler({ sqlAliasedBehavior: "alias", sqlBehavior: "sql" })));
      const orderByArray = Array.isArray(orderBy) ? orderBy : [orderBy];
      this.config.orderBy = orderByArray;
    } else {
      const orderByArray = columns;
      this.config.orderBy = orderByArray;
    }
    return this;
  }
  limit(limit) {
    this.config.limit = limit;
    return this;
  }
  returning(fields = this.table[SQLiteTable.Symbol.Columns]) {
    this.config.returning = orderSelectedFields(fields);
    return this;
  }
  getSQL() {
    return this.dialect.buildDeleteQuery(this.config);
  }
  toSQL() {
    const { typings: _typings, ...rest } = this.dialect.sqlToQuery(this.getSQL());
    return rest;
  }
  _prepare(isOneTimeQuery = true) {
    return this.session[isOneTimeQuery ? "prepareOneTimeQuery" : "prepareQuery"](this.dialect.sqlToQuery(this.getSQL()), this.config.returning, this.config.returning ? "all" : "run", true, undefined, {
      type: "delete",
      tables: extractUsedTable(this.config.table)
    });
  }
  prepare() {
    return this._prepare(false);
  }
  run = (placeholderValues) => {
    return this._prepare().run(placeholderValues);
  };
  all = (placeholderValues) => {
    return this._prepare().all(placeholderValues);
  };
  get = (placeholderValues) => {
    return this._prepare().get(placeholderValues);
  };
  values = (placeholderValues) => {
    return this._prepare().values(placeholderValues);
  };
  async execute(placeholderValues) {
    return this._prepare().execute(placeholderValues);
  }
  $dynamic() {
    return this;
  }
}

// ../../ts-spaces/uno-multiplayer/node_modules/drizzle-orm/casing.js
function toSnakeCase(input) {
  const words = input.replace(/['\u2019]/g, "").match(/[\da-z]+|[A-Z]+(?![a-z])|[A-Z][\da-z]+/g) ?? [];
  return words.map((word) => word.toLowerCase()).join("_");
}
function toCamelCase(input) {
  const words = input.replace(/['\u2019]/g, "").match(/[\da-z]+|[A-Z]+(?![a-z])|[A-Z][\da-z]+/g) ?? [];
  return words.reduce((acc, word, i) => {
    const formattedWord = i === 0 ? word.toLowerCase() : `${word[0].toUpperCase()}${word.slice(1)}`;
    return acc + formattedWord;
  }, "");
}
function noopCase(input) {
  return input;
}

class CasingCache {
  static [entityKind] = "CasingCache";
  cache = {};
  cachedTables = {};
  convert;
  constructor(casing) {
    this.convert = casing === "snake_case" ? toSnakeCase : casing === "camelCase" ? toCamelCase : noopCase;
  }
  getColumnCasing(column) {
    if (!column.keyAsName)
      return column.name;
    const schema = column.table[Table.Symbol.Schema] ?? "public";
    const tableName = column.table[Table.Symbol.OriginalName];
    const key = `${schema}.${tableName}.${column.name}`;
    if (!this.cache[key]) {
      this.cacheTable(column.table);
    }
    return this.cache[key];
  }
  cacheTable(table) {
    const schema = table[Table.Symbol.Schema] ?? "public";
    const tableName = table[Table.Symbol.OriginalName];
    const tableKey = `${schema}.${tableName}`;
    if (!this.cachedTables[tableKey]) {
      for (const column of Object.values(table[Table.Symbol.Columns])) {
        const columnKey = `${tableKey}.${column.name}`;
        this.cache[columnKey] = this.convert(column.name);
      }
      this.cachedTables[tableKey] = true;
    }
  }
  clearCache() {
    this.cache = {};
    this.cachedTables = {};
  }
}

// ../../ts-spaces/uno-multiplayer/node_modules/drizzle-orm/errors.js
class DrizzleError extends Error {
  static [entityKind] = "DrizzleError";
  constructor({ message, cause }) {
    super(message);
    this.name = "DrizzleError";
    this.cause = cause;
  }
}

class DrizzleQueryError extends Error {
  constructor(query, params, cause) {
    super(`Failed query: ${query}
params: ${params}`);
    this.query = query;
    this.params = params;
    this.cause = cause;
    Error.captureStackTrace(this, DrizzleQueryError);
    if (cause)
      this.cause = cause;
  }
}

class TransactionRollbackError extends DrizzleError {
  static [entityKind] = "TransactionRollbackError";
  constructor() {
    super({ message: "Rollback" });
  }
}

// ../../ts-spaces/uno-multiplayer/node_modules/drizzle-orm/sql/functions/aggregate.js
function count(expression) {
  return sql`count(${expression || sql.raw("*")})`.mapWith(Number);
}

// ../../ts-spaces/uno-multiplayer/node_modules/drizzle-orm/sqlite-core/view-base.js
class SQLiteViewBase extends View {
  static [entityKind] = "SQLiteViewBase";
}

// ../../ts-spaces/uno-multiplayer/node_modules/drizzle-orm/sqlite-core/dialect.js
class SQLiteDialect {
  static [entityKind] = "SQLiteDialect";
  casing;
  constructor(config) {
    this.casing = new CasingCache(config?.casing);
  }
  escapeName(name) {
    return `"${name.replace(/"/g, '""')}"`;
  }
  escapeParam(_num) {
    return "?";
  }
  escapeString(str) {
    return `'${str.replace(/'/g, "''")}'`;
  }
  buildWithCTE(queries) {
    if (!queries?.length)
      return;
    const withSqlChunks = [sql`with `];
    for (const [i, w] of queries.entries()) {
      withSqlChunks.push(sql`${sql.identifier(w._.alias)} as (${w._.sql})`);
      if (i < queries.length - 1) {
        withSqlChunks.push(sql`, `);
      }
    }
    withSqlChunks.push(sql` `);
    return sql.join(withSqlChunks);
  }
  buildDeleteQuery({
    table,
    where,
    returning,
    withList,
    limit,
    orderBy
  }) {
    const withSql = this.buildWithCTE(withList);
    const returningSql = returning ? sql` returning ${this.buildSelection(returning, { isSingleTable: true })}` : undefined;
    const whereSql = where ? sql` where ${where}` : undefined;
    const orderBySql = this.buildOrderBy(orderBy);
    const limitSql = this.buildLimit(limit);
    return sql`${withSql}delete from ${table}${whereSql}${returningSql}${orderBySql}${limitSql}`;
  }
  buildUpdateSet(table, set) {
    const tableColumns = table[Table.Symbol.Columns];
    const columnNames = Object.keys(tableColumns).filter((colName) => set[colName] !== undefined || tableColumns[colName]?.onUpdateFn !== undefined);
    const setSize = columnNames.length;
    return sql.join(columnNames.flatMap((colName, i) => {
      const col = tableColumns[colName];
      const onUpdateFnResult = col.onUpdateFn?.();
      const value = set[colName] ?? (is(onUpdateFnResult, SQL) ? onUpdateFnResult : sql.param(onUpdateFnResult, col));
      const res = sql`${sql.identifier(this.casing.getColumnCasing(col))} = ${value}`;
      if (i < setSize - 1) {
        return [res, sql.raw(", ")];
      }
      return [res];
    }));
  }
  buildUpdateQuery({
    table,
    set,
    where,
    returning,
    withList,
    joins,
    from,
    limit,
    orderBy
  }) {
    const withSql = this.buildWithCTE(withList);
    const setSql = this.buildUpdateSet(table, set);
    const fromSql = from && sql.join([sql.raw(" from "), this.buildFromTable(from)]);
    const joinsSql = this.buildJoins(joins);
    const returningSql = returning ? sql` returning ${this.buildSelection(returning, { isSingleTable: true })}` : undefined;
    const whereSql = where ? sql` where ${where}` : undefined;
    const orderBySql = this.buildOrderBy(orderBy);
    const limitSql = this.buildLimit(limit);
    return sql`${withSql}update ${table} set ${setSql}${fromSql}${joinsSql}${whereSql}${returningSql}${orderBySql}${limitSql}`;
  }
  buildSelection(fields, { isSingleTable = false } = {}) {
    const columnsLen = fields.length;
    const chunks = fields.flatMap(({ field }, i) => {
      const chunk = [];
      if (is(field, SQL.Aliased) && field.isSelectionField) {
        chunk.push(sql.identifier(field.fieldAlias));
      } else if (is(field, SQL.Aliased) || is(field, SQL)) {
        const query = is(field, SQL.Aliased) ? field.sql : field;
        if (isSingleTable) {
          chunk.push(new SQL(query.queryChunks.map((c) => {
            if (is(c, Column)) {
              return sql.identifier(this.casing.getColumnCasing(c));
            }
            return c;
          })));
        } else {
          chunk.push(query);
        }
        if (is(field, SQL.Aliased)) {
          chunk.push(sql` as ${sql.identifier(field.fieldAlias)}`);
        }
      } else if (is(field, Column)) {
        const tableName = field.table[Table.Symbol.Name];
        if (field.columnType === "SQLiteNumericBigInt") {
          if (isSingleTable) {
            chunk.push(sql`cast(${sql.identifier(this.casing.getColumnCasing(field))} as text)`);
          } else {
            chunk.push(sql`cast(${sql.identifier(tableName)}.${sql.identifier(this.casing.getColumnCasing(field))} as text)`);
          }
        } else {
          if (isSingleTable) {
            chunk.push(sql.identifier(this.casing.getColumnCasing(field)));
          } else {
            chunk.push(sql`${sql.identifier(tableName)}.${sql.identifier(this.casing.getColumnCasing(field))}`);
          }
        }
      } else if (is(field, Subquery)) {
        const entries = Object.entries(field._.selectedFields);
        if (entries.length === 1) {
          const entry = entries[0][1];
          const fieldDecoder = is(entry, SQL) ? entry.decoder : is(entry, Column) ? { mapFromDriverValue: (v) => entry.mapFromDriverValue(v) } : entry.sql.decoder;
          if (fieldDecoder)
            field._.sql.decoder = fieldDecoder;
        }
        chunk.push(field);
      }
      if (i < columnsLen - 1) {
        chunk.push(sql`, `);
      }
      return chunk;
    });
    return sql.join(chunks);
  }
  buildJoins(joins) {
    if (!joins || joins.length === 0) {
      return;
    }
    const joinsArray = [];
    if (joins) {
      for (const [index, joinMeta] of joins.entries()) {
        if (index === 0) {
          joinsArray.push(sql` `);
        }
        const table = joinMeta.table;
        const onSql = joinMeta.on ? sql` on ${joinMeta.on}` : undefined;
        if (is(table, SQLiteTable)) {
          const tableName = table[SQLiteTable.Symbol.Name];
          const tableSchema = table[SQLiteTable.Symbol.Schema];
          const origTableName = table[SQLiteTable.Symbol.OriginalName];
          const alias = tableName === origTableName ? undefined : joinMeta.alias;
          joinsArray.push(sql`${sql.raw(joinMeta.joinType)} join ${tableSchema ? sql`${sql.identifier(tableSchema)}.` : undefined}${sql.identifier(origTableName)}${alias && sql` ${sql.identifier(alias)}`}${onSql}`);
        } else {
          joinsArray.push(sql`${sql.raw(joinMeta.joinType)} join ${table}${onSql}`);
        }
        if (index < joins.length - 1) {
          joinsArray.push(sql` `);
        }
      }
    }
    return sql.join(joinsArray);
  }
  buildLimit(limit) {
    return typeof limit === "object" || typeof limit === "number" && limit >= 0 ? sql` limit ${limit}` : undefined;
  }
  buildOrderBy(orderBy) {
    const orderByList = [];
    if (orderBy) {
      for (const [index, orderByValue] of orderBy.entries()) {
        orderByList.push(orderByValue);
        if (index < orderBy.length - 1) {
          orderByList.push(sql`, `);
        }
      }
    }
    return orderByList.length > 0 ? sql` order by ${sql.join(orderByList)}` : undefined;
  }
  buildFromTable(table) {
    if (is(table, Table) && table[Table.Symbol.IsAlias]) {
      return sql`${sql`${sql.identifier(table[Table.Symbol.Schema] ?? "")}.`.if(table[Table.Symbol.Schema])}${sql.identifier(table[Table.Symbol.OriginalName])} ${sql.identifier(table[Table.Symbol.Name])}`;
    }
    return table;
  }
  buildSelectQuery({
    withList,
    fields,
    fieldsFlat,
    where,
    having,
    table,
    joins,
    orderBy,
    groupBy,
    limit,
    offset,
    distinct,
    setOperators
  }) {
    const fieldsList = fieldsFlat ?? orderSelectedFields(fields);
    for (const f of fieldsList) {
      if (is(f.field, Column) && getTableName(f.field.table) !== (is(table, Subquery) ? table._.alias : is(table, SQLiteViewBase) ? table[ViewBaseConfig].name : is(table, SQL) ? undefined : getTableName(table)) && !((table2) => joins?.some(({ alias }) => alias === (table2[Table.Symbol.IsAlias] ? getTableName(table2) : table2[Table.Symbol.BaseName])))(f.field.table)) {
        const tableName = getTableName(f.field.table);
        throw new Error(`Your "${f.path.join("->")}" field references a column "${tableName}"."${f.field.name}", but the table "${tableName}" is not part of the query! Did you forget to join it?`);
      }
    }
    const isSingleTable = !joins || joins.length === 0;
    const withSql = this.buildWithCTE(withList);
    const distinctSql = distinct ? sql` distinct` : undefined;
    const selection = this.buildSelection(fieldsList, { isSingleTable });
    const tableSql = this.buildFromTable(table);
    const joinsSql = this.buildJoins(joins);
    const whereSql = where ? sql` where ${where}` : undefined;
    const havingSql = having ? sql` having ${having}` : undefined;
    const groupByList = [];
    if (groupBy) {
      for (const [index, groupByValue] of groupBy.entries()) {
        groupByList.push(groupByValue);
        if (index < groupBy.length - 1) {
          groupByList.push(sql`, `);
        }
      }
    }
    const groupBySql = groupByList.length > 0 ? sql` group by ${sql.join(groupByList)}` : undefined;
    const orderBySql = this.buildOrderBy(orderBy);
    const limitSql = this.buildLimit(limit);
    const offsetSql = offset ? sql` offset ${offset}` : undefined;
    const finalQuery = sql`${withSql}select${distinctSql} ${selection} from ${tableSql}${joinsSql}${whereSql}${groupBySql}${havingSql}${orderBySql}${limitSql}${offsetSql}`;
    if (setOperators.length > 0) {
      return this.buildSetOperations(finalQuery, setOperators);
    }
    return finalQuery;
  }
  buildSetOperations(leftSelect, setOperators) {
    const [setOperator, ...rest] = setOperators;
    if (!setOperator) {
      throw new Error("Cannot pass undefined values to any set operator");
    }
    if (rest.length === 0) {
      return this.buildSetOperationQuery({ leftSelect, setOperator });
    }
    return this.buildSetOperations(this.buildSetOperationQuery({ leftSelect, setOperator }), rest);
  }
  buildSetOperationQuery({
    leftSelect,
    setOperator: { type, isAll, rightSelect, limit, orderBy, offset }
  }) {
    const leftChunk = sql`${leftSelect.getSQL()} `;
    const rightChunk = sql`${rightSelect.getSQL()}`;
    let orderBySql;
    if (orderBy && orderBy.length > 0) {
      const orderByValues = [];
      for (const singleOrderBy of orderBy) {
        if (is(singleOrderBy, SQLiteColumn)) {
          orderByValues.push(sql.identifier(singleOrderBy.name));
        } else if (is(singleOrderBy, SQL)) {
          for (let i = 0;i < singleOrderBy.queryChunks.length; i++) {
            const chunk = singleOrderBy.queryChunks[i];
            if (is(chunk, SQLiteColumn)) {
              singleOrderBy.queryChunks[i] = sql.identifier(this.casing.getColumnCasing(chunk));
            }
          }
          orderByValues.push(sql`${singleOrderBy}`);
        } else {
          orderByValues.push(sql`${singleOrderBy}`);
        }
      }
      orderBySql = sql` order by ${sql.join(orderByValues, sql`, `)}`;
    }
    const limitSql = typeof limit === "object" || typeof limit === "number" && limit >= 0 ? sql` limit ${limit}` : undefined;
    const operatorChunk = sql.raw(`${type} ${isAll ? "all " : ""}`);
    const offsetSql = offset ? sql` offset ${offset}` : undefined;
    return sql`${leftChunk}${operatorChunk}${rightChunk}${orderBySql}${limitSql}${offsetSql}`;
  }
  buildInsertQuery({
    table,
    values: valuesOrSelect,
    onConflict,
    returning,
    withList,
    select
  }) {
    const valuesSqlList = [];
    const columns = table[Table.Symbol.Columns];
    const colEntries = Object.entries(columns).filter(([_, col]) => !col.shouldDisableInsert());
    const insertOrder = colEntries.map(([, column]) => sql.identifier(this.casing.getColumnCasing(column)));
    if (select) {
      const select2 = valuesOrSelect;
      if (is(select2, SQL)) {
        valuesSqlList.push(select2);
      } else {
        valuesSqlList.push(select2.getSQL());
      }
    } else {
      const values = valuesOrSelect;
      valuesSqlList.push(sql.raw("values "));
      for (const [valueIndex, value] of values.entries()) {
        const valueList = [];
        for (const [fieldName, col] of colEntries) {
          const colValue = value[fieldName];
          if (colValue === undefined || is(colValue, Param) && colValue.value === undefined) {
            let defaultValue;
            if (col.default !== null && col.default !== undefined) {
              defaultValue = is(col.default, SQL) ? col.default : sql.param(col.default, col);
            } else if (col.defaultFn !== undefined) {
              const defaultFnResult = col.defaultFn();
              defaultValue = is(defaultFnResult, SQL) ? defaultFnResult : sql.param(defaultFnResult, col);
            } else if (!col.default && col.onUpdateFn !== undefined) {
              const onUpdateFnResult = col.onUpdateFn();
              defaultValue = is(onUpdateFnResult, SQL) ? onUpdateFnResult : sql.param(onUpdateFnResult, col);
            } else {
              defaultValue = sql`null`;
            }
            valueList.push(defaultValue);
          } else {
            valueList.push(colValue);
          }
        }
        valuesSqlList.push(valueList);
        if (valueIndex < values.length - 1) {
          valuesSqlList.push(sql`, `);
        }
      }
    }
    const withSql = this.buildWithCTE(withList);
    const valuesSql = sql.join(valuesSqlList);
    const returningSql = returning ? sql` returning ${this.buildSelection(returning, { isSingleTable: true })}` : undefined;
    const onConflictSql = onConflict?.length ? sql.join(onConflict) : undefined;
    return sql`${withSql}insert into ${table} ${insertOrder} ${valuesSql}${onConflictSql}${returningSql}`;
  }
  sqlToQuery(sql2, invokeSource) {
    return sql2.toQuery({
      casing: this.casing,
      escapeName: this.escapeName,
      escapeParam: this.escapeParam,
      escapeString: this.escapeString,
      invokeSource
    });
  }
  buildRelationalQuery({
    fullSchema,
    schema,
    tableNamesMap,
    table,
    tableConfig,
    queryConfig: config,
    tableAlias,
    nestedQueryRelation,
    joinOn
  }) {
    let selection = [];
    let limit, offset, orderBy = [], where;
    const joins = [];
    if (config === true) {
      const selectionEntries = Object.entries(tableConfig.columns);
      selection = selectionEntries.map(([key, value]) => ({
        dbKey: value.name,
        tsKey: key,
        field: aliasedTableColumn(value, tableAlias),
        relationTableTsKey: undefined,
        isJson: false,
        selection: []
      }));
    } else {
      const aliasedColumns = Object.fromEntries(Object.entries(tableConfig.columns).map(([key, value]) => [
        key,
        aliasedTableColumn(value, tableAlias)
      ]));
      if (config.where) {
        const whereSql = typeof config.where === "function" ? config.where(aliasedColumns, getOperators()) : config.where;
        where = whereSql && mapColumnsInSQLToAlias(whereSql, tableAlias);
      }
      const fieldsSelection = [];
      let selectedColumns = [];
      if (config.columns) {
        let isIncludeMode = false;
        for (const [field, value] of Object.entries(config.columns)) {
          if (value === undefined) {
            continue;
          }
          if (field in tableConfig.columns) {
            if (!isIncludeMode && value === true) {
              isIncludeMode = true;
            }
            selectedColumns.push(field);
          }
        }
        if (selectedColumns.length > 0) {
          selectedColumns = isIncludeMode ? selectedColumns.filter((c) => config.columns?.[c] === true) : Object.keys(tableConfig.columns).filter((key) => !selectedColumns.includes(key));
        }
      } else {
        selectedColumns = Object.keys(tableConfig.columns);
      }
      for (const field of selectedColumns) {
        const column = tableConfig.columns[field];
        fieldsSelection.push({ tsKey: field, value: column });
      }
      let selectedRelations = [];
      if (config.with) {
        selectedRelations = Object.entries(config.with).filter((entry) => !!entry[1]).map(([tsKey, queryConfig]) => ({
          tsKey,
          queryConfig,
          relation: tableConfig.relations[tsKey]
        }));
      }
      let extras;
      if (config.extras) {
        extras = typeof config.extras === "function" ? config.extras(aliasedColumns, { sql }) : config.extras;
        for (const [tsKey, value] of Object.entries(extras)) {
          fieldsSelection.push({
            tsKey,
            value: mapColumnsInAliasedSQLToAlias(value, tableAlias)
          });
        }
      }
      for (const { tsKey, value } of fieldsSelection) {
        selection.push({
          dbKey: is(value, SQL.Aliased) ? value.fieldAlias : tableConfig.columns[tsKey].name,
          tsKey,
          field: is(value, Column) ? aliasedTableColumn(value, tableAlias) : value,
          relationTableTsKey: undefined,
          isJson: false,
          selection: []
        });
      }
      let orderByOrig = typeof config.orderBy === "function" ? config.orderBy(aliasedColumns, getOrderByOperators()) : config.orderBy ?? [];
      if (!Array.isArray(orderByOrig)) {
        orderByOrig = [orderByOrig];
      }
      orderBy = orderByOrig.map((orderByValue) => {
        if (is(orderByValue, Column)) {
          return aliasedTableColumn(orderByValue, tableAlias);
        }
        return mapColumnsInSQLToAlias(orderByValue, tableAlias);
      });
      limit = config.limit;
      offset = config.offset;
      for (const {
        tsKey: selectedRelationTsKey,
        queryConfig: selectedRelationConfigValue,
        relation
      } of selectedRelations) {
        const normalizedRelation = normalizeRelation(schema, tableNamesMap, relation);
        const relationTableName = getTableUniqueName(relation.referencedTable);
        const relationTableTsName = tableNamesMap[relationTableName];
        const relationTableAlias = `${tableAlias}_${selectedRelationTsKey}`;
        const joinOn2 = and(...normalizedRelation.fields.map((field2, i) => eq(aliasedTableColumn(normalizedRelation.references[i], relationTableAlias), aliasedTableColumn(field2, tableAlias))));
        const builtRelation = this.buildRelationalQuery({
          fullSchema,
          schema,
          tableNamesMap,
          table: fullSchema[relationTableTsName],
          tableConfig: schema[relationTableTsName],
          queryConfig: is(relation, One) ? selectedRelationConfigValue === true ? { limit: 1 } : { ...selectedRelationConfigValue, limit: 1 } : selectedRelationConfigValue,
          tableAlias: relationTableAlias,
          joinOn: joinOn2,
          nestedQueryRelation: relation
        });
        const field = sql`(${builtRelation.sql})`.as(selectedRelationTsKey);
        selection.push({
          dbKey: selectedRelationTsKey,
          tsKey: selectedRelationTsKey,
          field,
          relationTableTsKey: relationTableTsName,
          isJson: true,
          selection: builtRelation.selection
        });
      }
    }
    if (selection.length === 0) {
      throw new DrizzleError({
        message: `No fields selected for table "${tableConfig.tsName}" ("${tableAlias}"). You need to have at least one item in "columns", "with" or "extras". If you need to select all columns, omit the "columns" key or set it to undefined.`
      });
    }
    let result;
    where = and(joinOn, where);
    if (nestedQueryRelation) {
      let field = sql`json_array(${sql.join(selection.map(({ field: field2 }) => is(field2, SQLiteColumn) ? sql.identifier(this.casing.getColumnCasing(field2)) : is(field2, SQL.Aliased) ? field2.sql : field2), sql`, `)})`;
      if (is(nestedQueryRelation, Many)) {
        field = sql`coalesce(json_group_array(${field}), json_array())`;
      }
      const nestedSelection = [
        {
          dbKey: "data",
          tsKey: "data",
          field: field.as("data"),
          isJson: true,
          relationTableTsKey: tableConfig.tsName,
          selection
        }
      ];
      const needsSubquery = limit !== undefined || offset !== undefined || orderBy.length > 0;
      if (needsSubquery) {
        result = this.buildSelectQuery({
          table: aliasedTable(table, tableAlias),
          fields: {},
          fieldsFlat: [
            {
              path: [],
              field: sql.raw("*")
            }
          ],
          where,
          limit,
          offset,
          orderBy,
          setOperators: []
        });
        where = undefined;
        limit = undefined;
        offset = undefined;
        orderBy = undefined;
      } else {
        result = aliasedTable(table, tableAlias);
      }
      result = this.buildSelectQuery({
        table: is(result, SQLiteTable) ? result : new Subquery(result, {}, tableAlias),
        fields: {},
        fieldsFlat: nestedSelection.map(({ field: field2 }) => ({
          path: [],
          field: is(field2, Column) ? aliasedTableColumn(field2, tableAlias) : field2
        })),
        joins,
        where,
        limit,
        offset,
        orderBy,
        setOperators: []
      });
    } else {
      result = this.buildSelectQuery({
        table: aliasedTable(table, tableAlias),
        fields: {},
        fieldsFlat: selection.map(({ field }) => ({
          path: [],
          field: is(field, Column) ? aliasedTableColumn(field, tableAlias) : field
        })),
        joins,
        where,
        limit,
        offset,
        orderBy,
        setOperators: []
      });
    }
    return {
      tableTsKey: tableConfig.tsName,
      sql: result,
      selection
    };
  }
}

class SQLiteSyncDialect extends SQLiteDialect {
  static [entityKind] = "SQLiteSyncDialect";
  migrate(migrations, session, config) {
    const migrationsTable = config === undefined ? "__drizzle_migrations" : typeof config === "string" ? "__drizzle_migrations" : config.migrationsTable ?? "__drizzle_migrations";
    const migrationTableCreate = sql`
			CREATE TABLE IF NOT EXISTS ${sql.identifier(migrationsTable)} (
				id SERIAL PRIMARY KEY,
				hash text NOT NULL,
				created_at numeric
			)
		`;
    session.run(migrationTableCreate);
    const dbMigrations = session.values(sql`SELECT id, hash, created_at FROM ${sql.identifier(migrationsTable)} ORDER BY created_at DESC LIMIT 1`);
    const lastDbMigration = dbMigrations[0] ?? undefined;
    session.run(sql`BEGIN`);
    try {
      for (const migration of migrations) {
        if (!lastDbMigration || Number(lastDbMigration[2]) < migration.folderMillis) {
          for (const stmt of migration.sql) {
            session.run(sql.raw(stmt));
          }
          session.run(sql`INSERT INTO ${sql.identifier(migrationsTable)} ("hash", "created_at") VALUES(${migration.hash}, ${migration.folderMillis})`);
        }
      }
      session.run(sql`COMMIT`);
    } catch (e) {
      session.run(sql`ROLLBACK`);
      throw e;
    }
  }
}

class SQLiteAsyncDialect extends SQLiteDialect {
  static [entityKind] = "SQLiteAsyncDialect";
  async migrate(migrations, session, config) {
    const migrationsTable = config === undefined ? "__drizzle_migrations" : typeof config === "string" ? "__drizzle_migrations" : config.migrationsTable ?? "__drizzle_migrations";
    const migrationTableCreate = sql`
			CREATE TABLE IF NOT EXISTS ${sql.identifier(migrationsTable)} (
				id SERIAL PRIMARY KEY,
				hash text NOT NULL,
				created_at numeric
			)
		`;
    await session.run(migrationTableCreate);
    const dbMigrations = await session.values(sql`SELECT id, hash, created_at FROM ${sql.identifier(migrationsTable)} ORDER BY created_at DESC LIMIT 1`);
    const lastDbMigration = dbMigrations[0] ?? undefined;
    await session.transaction(async (tx) => {
      for (const migration of migrations) {
        if (!lastDbMigration || Number(lastDbMigration[2]) < migration.folderMillis) {
          for (const stmt of migration.sql) {
            await tx.run(sql.raw(stmt));
          }
          await tx.run(sql`INSERT INTO ${sql.identifier(migrationsTable)} ("hash", "created_at") VALUES(${migration.hash}, ${migration.folderMillis})`);
        }
      }
    });
  }
}

// ../../ts-spaces/uno-multiplayer/node_modules/drizzle-orm/query-builders/query-builder.js
class TypedQueryBuilder {
  static [entityKind] = "TypedQueryBuilder";
  getSelectedFields() {
    return this._.selectedFields;
  }
}

// ../../ts-spaces/uno-multiplayer/node_modules/drizzle-orm/sqlite-core/query-builders/select.js
class SQLiteSelectBuilder {
  static [entityKind] = "SQLiteSelectBuilder";
  fields;
  session;
  dialect;
  withList;
  distinct;
  constructor(config) {
    this.fields = config.fields;
    this.session = config.session;
    this.dialect = config.dialect;
    this.withList = config.withList;
    this.distinct = config.distinct;
  }
  from(source) {
    const isPartialSelect = !!this.fields;
    let fields;
    if (this.fields) {
      fields = this.fields;
    } else if (is(source, Subquery)) {
      fields = Object.fromEntries(Object.keys(source._.selectedFields).map((key) => [key, source[key]]));
    } else if (is(source, SQLiteViewBase)) {
      fields = source[ViewBaseConfig].selectedFields;
    } else if (is(source, SQL)) {
      fields = {};
    } else {
      fields = getTableColumns(source);
    }
    return new SQLiteSelectBase({
      table: source,
      fields,
      isPartialSelect,
      session: this.session,
      dialect: this.dialect,
      withList: this.withList,
      distinct: this.distinct
    });
  }
}

class SQLiteSelectQueryBuilderBase extends TypedQueryBuilder {
  static [entityKind] = "SQLiteSelectQueryBuilder";
  _;
  config;
  joinsNotNullableMap;
  tableName;
  isPartialSelect;
  session;
  dialect;
  cacheConfig = undefined;
  usedTables = /* @__PURE__ */ new Set;
  constructor({ table, fields, isPartialSelect, session, dialect, withList, distinct }) {
    super();
    this.config = {
      withList,
      table,
      fields: { ...fields },
      distinct,
      setOperators: []
    };
    this.isPartialSelect = isPartialSelect;
    this.session = session;
    this.dialect = dialect;
    this._ = {
      selectedFields: fields,
      config: this.config
    };
    this.tableName = getTableLikeName(table);
    this.joinsNotNullableMap = typeof this.tableName === "string" ? { [this.tableName]: true } : {};
    for (const item of extractUsedTable(table))
      this.usedTables.add(item);
  }
  getUsedTables() {
    return [...this.usedTables];
  }
  createJoin(joinType) {
    return (table, on) => {
      const baseTableName = this.tableName;
      const tableName = getTableLikeName(table);
      for (const item of extractUsedTable(table))
        this.usedTables.add(item);
      if (typeof tableName === "string" && this.config.joins?.some((join) => join.alias === tableName)) {
        throw new Error(`Alias "${tableName}" is already used in this query`);
      }
      if (!this.isPartialSelect) {
        if (Object.keys(this.joinsNotNullableMap).length === 1 && typeof baseTableName === "string") {
          this.config.fields = {
            [baseTableName]: this.config.fields
          };
        }
        if (typeof tableName === "string" && !is(table, SQL)) {
          const selection = is(table, Subquery) ? table._.selectedFields : is(table, View) ? table[ViewBaseConfig].selectedFields : table[Table.Symbol.Columns];
          this.config.fields[tableName] = selection;
        }
      }
      if (typeof on === "function") {
        on = on(new Proxy(this.config.fields, new SelectionProxyHandler({ sqlAliasedBehavior: "sql", sqlBehavior: "sql" })));
      }
      if (!this.config.joins) {
        this.config.joins = [];
      }
      this.config.joins.push({ on, table, joinType, alias: tableName });
      if (typeof tableName === "string") {
        switch (joinType) {
          case "left": {
            this.joinsNotNullableMap[tableName] = false;
            break;
          }
          case "right": {
            this.joinsNotNullableMap = Object.fromEntries(Object.entries(this.joinsNotNullableMap).map(([key]) => [key, false]));
            this.joinsNotNullableMap[tableName] = true;
            break;
          }
          case "cross":
          case "inner": {
            this.joinsNotNullableMap[tableName] = true;
            break;
          }
          case "full": {
            this.joinsNotNullableMap = Object.fromEntries(Object.entries(this.joinsNotNullableMap).map(([key]) => [key, false]));
            this.joinsNotNullableMap[tableName] = false;
            break;
          }
        }
      }
      return this;
    };
  }
  leftJoin = this.createJoin("left");
  rightJoin = this.createJoin("right");
  innerJoin = this.createJoin("inner");
  fullJoin = this.createJoin("full");
  crossJoin = this.createJoin("cross");
  createSetOperator(type, isAll) {
    return (rightSelection) => {
      const rightSelect = typeof rightSelection === "function" ? rightSelection(getSQLiteSetOperators()) : rightSelection;
      if (!haveSameKeys(this.getSelectedFields(), rightSelect.getSelectedFields())) {
        throw new Error("Set operator error (union / intersect / except): selected fields are not the same or are in a different order");
      }
      this.config.setOperators.push({ type, isAll, rightSelect });
      return this;
    };
  }
  union = this.createSetOperator("union", false);
  unionAll = this.createSetOperator("union", true);
  intersect = this.createSetOperator("intersect", false);
  except = this.createSetOperator("except", false);
  addSetOperators(setOperators) {
    this.config.setOperators.push(...setOperators);
    return this;
  }
  where(where) {
    if (typeof where === "function") {
      where = where(new Proxy(this.config.fields, new SelectionProxyHandler({ sqlAliasedBehavior: "sql", sqlBehavior: "sql" })));
    }
    this.config.where = where;
    return this;
  }
  having(having) {
    if (typeof having === "function") {
      having = having(new Proxy(this.config.fields, new SelectionProxyHandler({ sqlAliasedBehavior: "sql", sqlBehavior: "sql" })));
    }
    this.config.having = having;
    return this;
  }
  groupBy(...columns) {
    if (typeof columns[0] === "function") {
      const groupBy = columns[0](new Proxy(this.config.fields, new SelectionProxyHandler({ sqlAliasedBehavior: "alias", sqlBehavior: "sql" })));
      this.config.groupBy = Array.isArray(groupBy) ? groupBy : [groupBy];
    } else {
      this.config.groupBy = columns;
    }
    return this;
  }
  orderBy(...columns) {
    if (typeof columns[0] === "function") {
      const orderBy = columns[0](new Proxy(this.config.fields, new SelectionProxyHandler({ sqlAliasedBehavior: "alias", sqlBehavior: "sql" })));
      const orderByArray = Array.isArray(orderBy) ? orderBy : [orderBy];
      if (this.config.setOperators.length > 0) {
        this.config.setOperators.at(-1).orderBy = orderByArray;
      } else {
        this.config.orderBy = orderByArray;
      }
    } else {
      const orderByArray = columns;
      if (this.config.setOperators.length > 0) {
        this.config.setOperators.at(-1).orderBy = orderByArray;
      } else {
        this.config.orderBy = orderByArray;
      }
    }
    return this;
  }
  limit(limit) {
    if (this.config.setOperators.length > 0) {
      this.config.setOperators.at(-1).limit = limit;
    } else {
      this.config.limit = limit;
    }
    return this;
  }
  offset(offset) {
    if (this.config.setOperators.length > 0) {
      this.config.setOperators.at(-1).offset = offset;
    } else {
      this.config.offset = offset;
    }
    return this;
  }
  getSQL() {
    return this.dialect.buildSelectQuery(this.config);
  }
  toSQL() {
    const { typings: _typings, ...rest } = this.dialect.sqlToQuery(this.getSQL());
    return rest;
  }
  as(alias) {
    const usedTables = [];
    usedTables.push(...extractUsedTable(this.config.table));
    if (this.config.joins) {
      for (const it of this.config.joins)
        usedTables.push(...extractUsedTable(it.table));
    }
    return new Proxy(new Subquery(this.getSQL(), this.config.fields, alias, false, [...new Set(usedTables)]), new SelectionProxyHandler({ alias, sqlAliasedBehavior: "alias", sqlBehavior: "error" }));
  }
  getSelectedFields() {
    return new Proxy(this.config.fields, new SelectionProxyHandler({ alias: this.tableName, sqlAliasedBehavior: "alias", sqlBehavior: "error" }));
  }
  $dynamic() {
    return this;
  }
}

class SQLiteSelectBase extends SQLiteSelectQueryBuilderBase {
  static [entityKind] = "SQLiteSelect";
  _prepare(isOneTimeQuery = true) {
    if (!this.session) {
      throw new Error("Cannot execute a query on a query builder. Please use a database instance instead.");
    }
    const fieldsList = orderSelectedFields(this.config.fields);
    const query = this.session[isOneTimeQuery ? "prepareOneTimeQuery" : "prepareQuery"](this.dialect.sqlToQuery(this.getSQL()), fieldsList, "all", true, undefined, {
      type: "select",
      tables: [...this.usedTables]
    }, this.cacheConfig);
    query.joinsNotNullableMap = this.joinsNotNullableMap;
    return query;
  }
  $withCache(config) {
    this.cacheConfig = config === undefined ? { config: {}, enable: true, autoInvalidate: true } : config === false ? { enable: false } : { enable: true, autoInvalidate: true, ...config };
    return this;
  }
  prepare() {
    return this._prepare(false);
  }
  run = (placeholderValues) => {
    return this._prepare().run(placeholderValues);
  };
  all = (placeholderValues) => {
    return this._prepare().all(placeholderValues);
  };
  get = (placeholderValues) => {
    return this._prepare().get(placeholderValues);
  };
  values = (placeholderValues) => {
    return this._prepare().values(placeholderValues);
  };
  async execute() {
    return this.all();
  }
}
applyMixins(SQLiteSelectBase, [QueryPromise]);
function createSetOperator(type, isAll) {
  return (leftSelect, rightSelect, ...restSelects) => {
    const setOperators = [rightSelect, ...restSelects].map((select) => ({
      type,
      isAll,
      rightSelect: select
    }));
    for (const setOperator of setOperators) {
      if (!haveSameKeys(leftSelect.getSelectedFields(), setOperator.rightSelect.getSelectedFields())) {
        throw new Error("Set operator error (union / intersect / except): selected fields are not the same or are in a different order");
      }
    }
    return leftSelect.addSetOperators(setOperators);
  };
}
var getSQLiteSetOperators = () => ({
  union,
  unionAll,
  intersect,
  except
});
var union = createSetOperator("union", false);
var unionAll = createSetOperator("union", true);
var intersect = createSetOperator("intersect", false);
var except = createSetOperator("except", false);

// ../../ts-spaces/uno-multiplayer/node_modules/drizzle-orm/sqlite-core/query-builders/query-builder.js
class QueryBuilder {
  static [entityKind] = "SQLiteQueryBuilder";
  dialect;
  dialectConfig;
  constructor(dialect) {
    this.dialect = is(dialect, SQLiteDialect) ? dialect : undefined;
    this.dialectConfig = is(dialect, SQLiteDialect) ? undefined : dialect;
  }
  $with = (alias, selection) => {
    const queryBuilder = this;
    const as = (qb) => {
      if (typeof qb === "function") {
        qb = qb(queryBuilder);
      }
      return new Proxy(new WithSubquery(qb.getSQL(), selection ?? ("getSelectedFields" in qb ? qb.getSelectedFields() ?? {} : {}), alias, true), new SelectionProxyHandler({ alias, sqlAliasedBehavior: "alias", sqlBehavior: "error" }));
    };
    return { as };
  };
  with(...queries) {
    const self = this;
    function select(fields) {
      return new SQLiteSelectBuilder({
        fields: fields ?? undefined,
        session: undefined,
        dialect: self.getDialect(),
        withList: queries
      });
    }
    function selectDistinct(fields) {
      return new SQLiteSelectBuilder({
        fields: fields ?? undefined,
        session: undefined,
        dialect: self.getDialect(),
        withList: queries,
        distinct: true
      });
    }
    return { select, selectDistinct };
  }
  select(fields) {
    return new SQLiteSelectBuilder({ fields: fields ?? undefined, session: undefined, dialect: this.getDialect() });
  }
  selectDistinct(fields) {
    return new SQLiteSelectBuilder({
      fields: fields ?? undefined,
      session: undefined,
      dialect: this.getDialect(),
      distinct: true
    });
  }
  getDialect() {
    if (!this.dialect) {
      this.dialect = new SQLiteSyncDialect(this.dialectConfig);
    }
    return this.dialect;
  }
}

// ../../ts-spaces/uno-multiplayer/node_modules/drizzle-orm/sqlite-core/query-builders/insert.js
class SQLiteInsertBuilder {
  constructor(table, session, dialect, withList) {
    this.table = table;
    this.session = session;
    this.dialect = dialect;
    this.withList = withList;
  }
  static [entityKind] = "SQLiteInsertBuilder";
  values(values) {
    values = Array.isArray(values) ? values : [values];
    if (values.length === 0) {
      throw new Error("values() must be called with at least one value");
    }
    const mappedValues = values.map((entry) => {
      const result = {};
      const cols = this.table[Table.Symbol.Columns];
      for (const colKey of Object.keys(entry)) {
        const colValue = entry[colKey];
        result[colKey] = is(colValue, SQL) ? colValue : new Param(colValue, cols[colKey]);
      }
      return result;
    });
    return new SQLiteInsertBase(this.table, mappedValues, this.session, this.dialect, this.withList);
  }
  select(selectQuery) {
    const select = typeof selectQuery === "function" ? selectQuery(new QueryBuilder) : selectQuery;
    if (!is(select, SQL) && !haveSameKeys(this.table[Columns], select._.selectedFields)) {
      throw new Error("Insert select error: selected fields are not the same or are in a different order compared to the table definition");
    }
    return new SQLiteInsertBase(this.table, select, this.session, this.dialect, this.withList, true);
  }
}

class SQLiteInsertBase extends QueryPromise {
  constructor(table, values, session, dialect, withList, select) {
    super();
    this.session = session;
    this.dialect = dialect;
    this.config = { table, values, withList, select };
  }
  static [entityKind] = "SQLiteInsert";
  config;
  returning(fields = this.config.table[SQLiteTable.Symbol.Columns]) {
    this.config.returning = orderSelectedFields(fields);
    return this;
  }
  onConflictDoNothing(config = {}) {
    if (!this.config.onConflict)
      this.config.onConflict = [];
    if (config.target === undefined) {
      this.config.onConflict.push(sql` on conflict do nothing`);
    } else {
      const targetSql = Array.isArray(config.target) ? sql`${config.target}` : sql`${[config.target]}`;
      const whereSql = config.where ? sql` where ${config.where}` : sql``;
      this.config.onConflict.push(sql` on conflict ${targetSql} do nothing${whereSql}`);
    }
    return this;
  }
  onConflictDoUpdate(config) {
    if (config.where && (config.targetWhere || config.setWhere)) {
      throw new Error('You cannot use both "where" and "targetWhere"/"setWhere" at the same time - "where" is deprecated, use "targetWhere" or "setWhere" instead.');
    }
    if (!this.config.onConflict)
      this.config.onConflict = [];
    const whereSql = config.where ? sql` where ${config.where}` : undefined;
    const targetWhereSql = config.targetWhere ? sql` where ${config.targetWhere}` : undefined;
    const setWhereSql = config.setWhere ? sql` where ${config.setWhere}` : undefined;
    const targetSql = Array.isArray(config.target) ? sql`${config.target}` : sql`${[config.target]}`;
    const setSql = this.dialect.buildUpdateSet(this.config.table, mapUpdateSet(this.config.table, config.set));
    this.config.onConflict.push(sql` on conflict ${targetSql}${targetWhereSql} do update set ${setSql}${whereSql}${setWhereSql}`);
    return this;
  }
  getSQL() {
    return this.dialect.buildInsertQuery(this.config);
  }
  toSQL() {
    const { typings: _typings, ...rest } = this.dialect.sqlToQuery(this.getSQL());
    return rest;
  }
  _prepare(isOneTimeQuery = true) {
    return this.session[isOneTimeQuery ? "prepareOneTimeQuery" : "prepareQuery"](this.dialect.sqlToQuery(this.getSQL()), this.config.returning, this.config.returning ? "all" : "run", true, undefined, {
      type: "insert",
      tables: extractUsedTable(this.config.table)
    });
  }
  prepare() {
    return this._prepare(false);
  }
  run = (placeholderValues) => {
    return this._prepare().run(placeholderValues);
  };
  all = (placeholderValues) => {
    return this._prepare().all(placeholderValues);
  };
  get = (placeholderValues) => {
    return this._prepare().get(placeholderValues);
  };
  values = (placeholderValues) => {
    return this._prepare().values(placeholderValues);
  };
  async execute() {
    return this.config.returning ? this.all() : this.run();
  }
  $dynamic() {
    return this;
  }
}

// ../../ts-spaces/uno-multiplayer/node_modules/drizzle-orm/sqlite-core/query-builders/update.js
class SQLiteUpdateBuilder {
  constructor(table, session, dialect, withList) {
    this.table = table;
    this.session = session;
    this.dialect = dialect;
    this.withList = withList;
  }
  static [entityKind] = "SQLiteUpdateBuilder";
  set(values) {
    return new SQLiteUpdateBase(this.table, mapUpdateSet(this.table, values), this.session, this.dialect, this.withList);
  }
}

class SQLiteUpdateBase extends QueryPromise {
  constructor(table, set, session, dialect, withList) {
    super();
    this.session = session;
    this.dialect = dialect;
    this.config = { set, table, withList, joins: [] };
  }
  static [entityKind] = "SQLiteUpdate";
  config;
  from(source) {
    this.config.from = source;
    return this;
  }
  createJoin(joinType) {
    return (table, on) => {
      const tableName = getTableLikeName(table);
      if (typeof tableName === "string" && this.config.joins.some((join) => join.alias === tableName)) {
        throw new Error(`Alias "${tableName}" is already used in this query`);
      }
      if (typeof on === "function") {
        const from = this.config.from ? is(table, SQLiteTable) ? table[Table.Symbol.Columns] : is(table, Subquery) ? table._.selectedFields : is(table, SQLiteViewBase) ? table[ViewBaseConfig].selectedFields : undefined : undefined;
        on = on(new Proxy(this.config.table[Table.Symbol.Columns], new SelectionProxyHandler({ sqlAliasedBehavior: "sql", sqlBehavior: "sql" })), from && new Proxy(from, new SelectionProxyHandler({ sqlAliasedBehavior: "sql", sqlBehavior: "sql" })));
      }
      this.config.joins.push({ on, table, joinType, alias: tableName });
      return this;
    };
  }
  leftJoin = this.createJoin("left");
  rightJoin = this.createJoin("right");
  innerJoin = this.createJoin("inner");
  fullJoin = this.createJoin("full");
  where(where) {
    this.config.where = where;
    return this;
  }
  orderBy(...columns) {
    if (typeof columns[0] === "function") {
      const orderBy = columns[0](new Proxy(this.config.table[Table.Symbol.Columns], new SelectionProxyHandler({ sqlAliasedBehavior: "alias", sqlBehavior: "sql" })));
      const orderByArray = Array.isArray(orderBy) ? orderBy : [orderBy];
      this.config.orderBy = orderByArray;
    } else {
      const orderByArray = columns;
      this.config.orderBy = orderByArray;
    }
    return this;
  }
  limit(limit) {
    this.config.limit = limit;
    return this;
  }
  returning(fields = this.config.table[SQLiteTable.Symbol.Columns]) {
    this.config.returning = orderSelectedFields(fields);
    return this;
  }
  getSQL() {
    return this.dialect.buildUpdateQuery(this.config);
  }
  toSQL() {
    const { typings: _typings, ...rest } = this.dialect.sqlToQuery(this.getSQL());
    return rest;
  }
  _prepare(isOneTimeQuery = true) {
    return this.session[isOneTimeQuery ? "prepareOneTimeQuery" : "prepareQuery"](this.dialect.sqlToQuery(this.getSQL()), this.config.returning, this.config.returning ? "all" : "run", true, undefined, {
      type: "insert",
      tables: extractUsedTable(this.config.table)
    });
  }
  prepare() {
    return this._prepare(false);
  }
  run = (placeholderValues) => {
    return this._prepare().run(placeholderValues);
  };
  all = (placeholderValues) => {
    return this._prepare().all(placeholderValues);
  };
  get = (placeholderValues) => {
    return this._prepare().get(placeholderValues);
  };
  values = (placeholderValues) => {
    return this._prepare().values(placeholderValues);
  };
  async execute() {
    return this.config.returning ? this.all() : this.run();
  }
  $dynamic() {
    return this;
  }
}

// ../../ts-spaces/uno-multiplayer/node_modules/drizzle-orm/sqlite-core/query-builders/count.js
class SQLiteCountBuilder extends SQL {
  constructor(params) {
    super(SQLiteCountBuilder.buildEmbeddedCount(params.source, params.filters).queryChunks);
    this.params = params;
    this.session = params.session;
    this.sql = SQLiteCountBuilder.buildCount(params.source, params.filters);
  }
  sql;
  static [entityKind] = "SQLiteCountBuilderAsync";
  [Symbol.toStringTag] = "SQLiteCountBuilderAsync";
  session;
  static buildEmbeddedCount(source, filters) {
    return sql`(select count(*) from ${source}${sql.raw(" where ").if(filters)}${filters})`;
  }
  static buildCount(source, filters) {
    return sql`select count(*) from ${source}${sql.raw(" where ").if(filters)}${filters}`;
  }
  then(onfulfilled, onrejected) {
    return Promise.resolve(this.session.count(this.sql)).then(onfulfilled, onrejected);
  }
  catch(onRejected) {
    return this.then(undefined, onRejected);
  }
  finally(onFinally) {
    return this.then((value) => {
      onFinally?.();
      return value;
    }, (reason) => {
      onFinally?.();
      throw reason;
    });
  }
}

// ../../ts-spaces/uno-multiplayer/node_modules/drizzle-orm/sqlite-core/query-builders/query.js
class RelationalQueryBuilder {
  constructor(mode, fullSchema, schema, tableNamesMap, table, tableConfig, dialect, session) {
    this.mode = mode;
    this.fullSchema = fullSchema;
    this.schema = schema;
    this.tableNamesMap = tableNamesMap;
    this.table = table;
    this.tableConfig = tableConfig;
    this.dialect = dialect;
    this.session = session;
  }
  static [entityKind] = "SQLiteAsyncRelationalQueryBuilder";
  findMany(config) {
    return this.mode === "sync" ? new SQLiteSyncRelationalQuery(this.fullSchema, this.schema, this.tableNamesMap, this.table, this.tableConfig, this.dialect, this.session, config ? config : {}, "many") : new SQLiteRelationalQuery(this.fullSchema, this.schema, this.tableNamesMap, this.table, this.tableConfig, this.dialect, this.session, config ? config : {}, "many");
  }
  findFirst(config) {
    return this.mode === "sync" ? new SQLiteSyncRelationalQuery(this.fullSchema, this.schema, this.tableNamesMap, this.table, this.tableConfig, this.dialect, this.session, config ? { ...config, limit: 1 } : { limit: 1 }, "first") : new SQLiteRelationalQuery(this.fullSchema, this.schema, this.tableNamesMap, this.table, this.tableConfig, this.dialect, this.session, config ? { ...config, limit: 1 } : { limit: 1 }, "first");
  }
}

class SQLiteRelationalQuery extends QueryPromise {
  constructor(fullSchema, schema, tableNamesMap, table, tableConfig, dialect, session, config, mode) {
    super();
    this.fullSchema = fullSchema;
    this.schema = schema;
    this.tableNamesMap = tableNamesMap;
    this.table = table;
    this.tableConfig = tableConfig;
    this.dialect = dialect;
    this.session = session;
    this.config = config;
    this.mode = mode;
  }
  static [entityKind] = "SQLiteAsyncRelationalQuery";
  mode;
  getSQL() {
    return this.dialect.buildRelationalQuery({
      fullSchema: this.fullSchema,
      schema: this.schema,
      tableNamesMap: this.tableNamesMap,
      table: this.table,
      tableConfig: this.tableConfig,
      queryConfig: this.config,
      tableAlias: this.tableConfig.tsName
    }).sql;
  }
  _prepare(isOneTimeQuery = false) {
    const { query, builtQuery } = this._toSQL();
    return this.session[isOneTimeQuery ? "prepareOneTimeQuery" : "prepareQuery"](builtQuery, undefined, this.mode === "first" ? "get" : "all", true, (rawRows, mapColumnValue) => {
      const rows = rawRows.map((row) => mapRelationalRow(this.schema, this.tableConfig, row, query.selection, mapColumnValue));
      if (this.mode === "first") {
        return rows[0];
      }
      return rows;
    });
  }
  prepare() {
    return this._prepare(false);
  }
  _toSQL() {
    const query = this.dialect.buildRelationalQuery({
      fullSchema: this.fullSchema,
      schema: this.schema,
      tableNamesMap: this.tableNamesMap,
      table: this.table,
      tableConfig: this.tableConfig,
      queryConfig: this.config,
      tableAlias: this.tableConfig.tsName
    });
    const builtQuery = this.dialect.sqlToQuery(query.sql);
    return { query, builtQuery };
  }
  toSQL() {
    return this._toSQL().builtQuery;
  }
  executeRaw() {
    if (this.mode === "first") {
      return this._prepare(false).get();
    }
    return this._prepare(false).all();
  }
  async execute() {
    return this.executeRaw();
  }
}

class SQLiteSyncRelationalQuery extends SQLiteRelationalQuery {
  static [entityKind] = "SQLiteSyncRelationalQuery";
  sync() {
    return this.executeRaw();
  }
}

// ../../ts-spaces/uno-multiplayer/node_modules/drizzle-orm/sqlite-core/query-builders/raw.js
class SQLiteRaw extends QueryPromise {
  constructor(execute, getSQL, action, dialect, mapBatchResult) {
    super();
    this.execute = execute;
    this.getSQL = getSQL;
    this.dialect = dialect;
    this.mapBatchResult = mapBatchResult;
    this.config = { action };
  }
  static [entityKind] = "SQLiteRaw";
  config;
  getQuery() {
    return { ...this.dialect.sqlToQuery(this.getSQL()), method: this.config.action };
  }
  mapResult(result, isFromBatch) {
    return isFromBatch ? this.mapBatchResult(result) : result;
  }
  _prepare() {
    return this;
  }
  isResponseInArrayMode() {
    return false;
  }
}

// ../../ts-spaces/uno-multiplayer/node_modules/drizzle-orm/sqlite-core/db.js
class BaseSQLiteDatabase {
  constructor(resultKind, dialect, session, schema) {
    this.resultKind = resultKind;
    this.dialect = dialect;
    this.session = session;
    this._ = schema ? {
      schema: schema.schema,
      fullSchema: schema.fullSchema,
      tableNamesMap: schema.tableNamesMap
    } : {
      schema: undefined,
      fullSchema: {},
      tableNamesMap: {}
    };
    this.query = {};
    const query = this.query;
    if (this._.schema) {
      for (const [tableName, columns] of Object.entries(this._.schema)) {
        query[tableName] = new RelationalQueryBuilder(resultKind, schema.fullSchema, this._.schema, this._.tableNamesMap, schema.fullSchema[tableName], columns, dialect, session);
      }
    }
    this.$cache = { invalidate: async (_params) => {} };
  }
  static [entityKind] = "BaseSQLiteDatabase";
  query;
  $with = (alias, selection) => {
    const self = this;
    const as = (qb) => {
      if (typeof qb === "function") {
        qb = qb(new QueryBuilder(self.dialect));
      }
      return new Proxy(new WithSubquery(qb.getSQL(), selection ?? ("getSelectedFields" in qb ? qb.getSelectedFields() ?? {} : {}), alias, true), new SelectionProxyHandler({ alias, sqlAliasedBehavior: "alias", sqlBehavior: "error" }));
    };
    return { as };
  };
  $count(source, filters) {
    return new SQLiteCountBuilder({ source, filters, session: this.session });
  }
  with(...queries) {
    const self = this;
    function select(fields) {
      return new SQLiteSelectBuilder({
        fields: fields ?? undefined,
        session: self.session,
        dialect: self.dialect,
        withList: queries
      });
    }
    function selectDistinct(fields) {
      return new SQLiteSelectBuilder({
        fields: fields ?? undefined,
        session: self.session,
        dialect: self.dialect,
        withList: queries,
        distinct: true
      });
    }
    function update(table) {
      return new SQLiteUpdateBuilder(table, self.session, self.dialect, queries);
    }
    function insert(into) {
      return new SQLiteInsertBuilder(into, self.session, self.dialect, queries);
    }
    function delete_(from) {
      return new SQLiteDeleteBase(from, self.session, self.dialect, queries);
    }
    return { select, selectDistinct, update, insert, delete: delete_ };
  }
  select(fields) {
    return new SQLiteSelectBuilder({ fields: fields ?? undefined, session: this.session, dialect: this.dialect });
  }
  selectDistinct(fields) {
    return new SQLiteSelectBuilder({
      fields: fields ?? undefined,
      session: this.session,
      dialect: this.dialect,
      distinct: true
    });
  }
  update(table) {
    return new SQLiteUpdateBuilder(table, this.session, this.dialect);
  }
  $cache;
  insert(into) {
    return new SQLiteInsertBuilder(into, this.session, this.dialect);
  }
  delete(from) {
    return new SQLiteDeleteBase(from, this.session, this.dialect);
  }
  run(query) {
    const sequel = typeof query === "string" ? sql.raw(query) : query.getSQL();
    if (this.resultKind === "async") {
      return new SQLiteRaw(async () => this.session.run(sequel), () => sequel, "run", this.dialect, this.session.extractRawRunValueFromBatchResult.bind(this.session));
    }
    return this.session.run(sequel);
  }
  all(query) {
    const sequel = typeof query === "string" ? sql.raw(query) : query.getSQL();
    if (this.resultKind === "async") {
      return new SQLiteRaw(async () => this.session.all(sequel), () => sequel, "all", this.dialect, this.session.extractRawAllValueFromBatchResult.bind(this.session));
    }
    return this.session.all(sequel);
  }
  get(query) {
    const sequel = typeof query === "string" ? sql.raw(query) : query.getSQL();
    if (this.resultKind === "async") {
      return new SQLiteRaw(async () => this.session.get(sequel), () => sequel, "get", this.dialect, this.session.extractRawGetValueFromBatchResult.bind(this.session));
    }
    return this.session.get(sequel);
  }
  values(query) {
    const sequel = typeof query === "string" ? sql.raw(query) : query.getSQL();
    if (this.resultKind === "async") {
      return new SQLiteRaw(async () => this.session.values(sequel), () => sequel, "values", this.dialect, this.session.extractRawValuesValueFromBatchResult.bind(this.session));
    }
    return this.session.values(sequel);
  }
  transaction(transaction, config) {
    return this.session.transaction(transaction, config);
  }
}

// ../../ts-spaces/uno-multiplayer/node_modules/drizzle-orm/cache/core/cache.js
class Cache {
  static [entityKind] = "Cache";
}

class NoopCache extends Cache {
  strategy() {
    return "all";
  }
  static [entityKind] = "NoopCache";
  async get(_key) {
    return;
  }
  async put(_hashedQuery, _response, _tables, _config) {}
  async onMutate(_params) {}
}
async function hashQuery(sql, params) {
  const dataToHash = `${sql}-${JSON.stringify(params)}`;
  const encoder = new TextEncoder;
  const data = encoder.encode(dataToHash);
  const hashBuffer = await crypto.subtle.digest("SHA-256", data);
  const hashArray = [...new Uint8Array(hashBuffer)];
  const hashHex = hashArray.map((b) => b.toString(16).padStart(2, "0")).join("");
  return hashHex;
}

// ../../ts-spaces/uno-multiplayer/node_modules/drizzle-orm/sqlite-core/session.js
class ExecuteResultSync extends QueryPromise {
  constructor(resultCb) {
    super();
    this.resultCb = resultCb;
  }
  static [entityKind] = "ExecuteResultSync";
  async execute() {
    return this.resultCb();
  }
  sync() {
    return this.resultCb();
  }
}

class SQLitePreparedQuery {
  constructor(mode, executeMethod, query, cache, queryMetadata, cacheConfig) {
    this.mode = mode;
    this.executeMethod = executeMethod;
    this.query = query;
    this.cache = cache;
    this.queryMetadata = queryMetadata;
    this.cacheConfig = cacheConfig;
    if (cache && cache.strategy() === "all" && cacheConfig === undefined) {
      this.cacheConfig = { enable: true, autoInvalidate: true };
    }
    if (!this.cacheConfig?.enable) {
      this.cacheConfig = undefined;
    }
  }
  static [entityKind] = "PreparedQuery";
  joinsNotNullableMap;
  async queryWithCache(queryString, params, query) {
    if (this.cache === undefined || is(this.cache, NoopCache) || this.queryMetadata === undefined) {
      try {
        return await query();
      } catch (e) {
        throw new DrizzleQueryError(queryString, params, e);
      }
    }
    if (this.cacheConfig && !this.cacheConfig.enable) {
      try {
        return await query();
      } catch (e) {
        throw new DrizzleQueryError(queryString, params, e);
      }
    }
    if ((this.queryMetadata.type === "insert" || this.queryMetadata.type === "update" || this.queryMetadata.type === "delete") && this.queryMetadata.tables.length > 0) {
      try {
        const [res] = await Promise.all([
          query(),
          this.cache.onMutate({ tables: this.queryMetadata.tables })
        ]);
        return res;
      } catch (e) {
        throw new DrizzleQueryError(queryString, params, e);
      }
    }
    if (!this.cacheConfig) {
      try {
        return await query();
      } catch (e) {
        throw new DrizzleQueryError(queryString, params, e);
      }
    }
    if (this.queryMetadata.type === "select") {
      const fromCache = await this.cache.get(this.cacheConfig.tag ?? await hashQuery(queryString, params), this.queryMetadata.tables, this.cacheConfig.tag !== undefined, this.cacheConfig.autoInvalidate);
      if (fromCache === undefined) {
        let result;
        try {
          result = await query();
        } catch (e) {
          throw new DrizzleQueryError(queryString, params, e);
        }
        await this.cache.put(this.cacheConfig.tag ?? await hashQuery(queryString, params), result, this.cacheConfig.autoInvalidate ? this.queryMetadata.tables : [], this.cacheConfig.tag !== undefined, this.cacheConfig.config);
        return result;
      }
      return fromCache;
    }
    try {
      return await query();
    } catch (e) {
      throw new DrizzleQueryError(queryString, params, e);
    }
  }
  getQuery() {
    return this.query;
  }
  mapRunResult(result, _isFromBatch) {
    return result;
  }
  mapAllResult(_result, _isFromBatch) {
    throw new Error("Not implemented");
  }
  mapGetResult(_result, _isFromBatch) {
    throw new Error("Not implemented");
  }
  execute(placeholderValues) {
    if (this.mode === "async") {
      return this[this.executeMethod](placeholderValues);
    }
    return new ExecuteResultSync(() => this[this.executeMethod](placeholderValues));
  }
  mapResult(response, isFromBatch) {
    switch (this.executeMethod) {
      case "run": {
        return this.mapRunResult(response, isFromBatch);
      }
      case "all": {
        return this.mapAllResult(response, isFromBatch);
      }
      case "get": {
        return this.mapGetResult(response, isFromBatch);
      }
    }
  }
}

class SQLiteSession {
  constructor(dialect) {
    this.dialect = dialect;
  }
  static [entityKind] = "SQLiteSession";
  prepareOneTimeQuery(query, fields, executeMethod, isResponseInArrayMode, customResultMapper, queryMetadata, cacheConfig) {
    return this.prepareQuery(query, fields, executeMethod, isResponseInArrayMode, customResultMapper, queryMetadata, cacheConfig);
  }
  run(query) {
    const staticQuery = this.dialect.sqlToQuery(query);
    try {
      return this.prepareOneTimeQuery(staticQuery, undefined, "run", false).run();
    } catch (err) {
      throw new DrizzleError({ cause: err, message: `Failed to run the query '${staticQuery.sql}'` });
    }
  }
  extractRawRunValueFromBatchResult(result) {
    return result;
  }
  all(query) {
    return this.prepareOneTimeQuery(this.dialect.sqlToQuery(query), undefined, "run", false).all();
  }
  extractRawAllValueFromBatchResult(_result) {
    throw new Error("Not implemented");
  }
  get(query) {
    return this.prepareOneTimeQuery(this.dialect.sqlToQuery(query), undefined, "run", false).get();
  }
  extractRawGetValueFromBatchResult(_result) {
    throw new Error("Not implemented");
  }
  values(query) {
    return this.prepareOneTimeQuery(this.dialect.sqlToQuery(query), undefined, "run", false).values();
  }
  async count(sql) {
    const result = await this.values(sql);
    return result[0][0];
  }
  extractRawValuesValueFromBatchResult(_result) {
    throw new Error("Not implemented");
  }
}

class SQLiteTransaction extends BaseSQLiteDatabase {
  constructor(resultType, dialect, session, schema, nestedIndex = 0) {
    super(resultType, dialect, session, schema);
    this.schema = schema;
    this.nestedIndex = nestedIndex;
  }
  static [entityKind] = "SQLiteTransaction";
  rollback() {
    throw new TransactionRollbackError;
  }
}

// ../../ts-spaces/uno-multiplayer/node_modules/drizzle-orm/sqlite-proxy/session.js
class SQLiteRemoteSession extends SQLiteSession {
  constructor(client, dialect, schema, batchCLient, options = {}) {
    super(dialect);
    this.client = client;
    this.schema = schema;
    this.batchCLient = batchCLient;
    this.logger = options.logger ?? new NoopLogger;
    this.cache = options.cache ?? new NoopCache;
  }
  static [entityKind] = "SQLiteRemoteSession";
  logger;
  cache;
  prepareQuery(query, fields, executeMethod, isResponseInArrayMode, customResultMapper, queryMetadata, cacheConfig) {
    return new RemotePreparedQuery(this.client, query, this.logger, this.cache, queryMetadata, cacheConfig, fields, executeMethod, isResponseInArrayMode, customResultMapper);
  }
  async batch(queries) {
    const preparedQueries = [];
    const builtQueries = [];
    for (const query of queries) {
      const preparedQuery = query._prepare();
      const builtQuery = preparedQuery.getQuery();
      preparedQueries.push(preparedQuery);
      builtQueries.push({ sql: builtQuery.sql, params: builtQuery.params, method: builtQuery.method });
    }
    const batchResults = await this.batchCLient(builtQueries);
    return batchResults.map((result, i) => preparedQueries[i].mapResult(result, true));
  }
  async transaction(transaction, config) {
    const tx = new SQLiteProxyTransaction("async", this.dialect, this, this.schema);
    await this.run(sql.raw(`begin${config?.behavior ? " " + config.behavior : ""}`));
    try {
      const result = await transaction(tx);
      await this.run(sql`commit`);
      return result;
    } catch (err) {
      await this.run(sql`rollback`);
      throw err;
    }
  }
  extractRawAllValueFromBatchResult(result) {
    return result.rows;
  }
  extractRawGetValueFromBatchResult(result) {
    return result.rows[0];
  }
  extractRawValuesValueFromBatchResult(result) {
    return result.rows;
  }
}

class SQLiteProxyTransaction extends SQLiteTransaction {
  static [entityKind] = "SQLiteProxyTransaction";
  async transaction(transaction) {
    const savepointName = `sp${this.nestedIndex}`;
    const tx = new SQLiteProxyTransaction("async", this.dialect, this.session, this.schema, this.nestedIndex + 1);
    await this.session.run(sql.raw(`savepoint ${savepointName}`));
    try {
      const result = await transaction(tx);
      await this.session.run(sql.raw(`release savepoint ${savepointName}`));
      return result;
    } catch (err) {
      await this.session.run(sql.raw(`rollback to savepoint ${savepointName}`));
      throw err;
    }
  }
}

class RemotePreparedQuery extends SQLitePreparedQuery {
  constructor(client, query, logger, cache, queryMetadata, cacheConfig, fields, executeMethod, _isResponseInArrayMode, customResultMapper) {
    super("async", executeMethod, query, cache, queryMetadata, cacheConfig);
    this.client = client;
    this.logger = logger;
    this.fields = fields;
    this._isResponseInArrayMode = _isResponseInArrayMode;
    this.customResultMapper = customResultMapper;
    this.customResultMapper = customResultMapper;
    this.method = executeMethod;
  }
  static [entityKind] = "SQLiteProxyPreparedQuery";
  method;
  getQuery() {
    return { ...this.query, method: this.method };
  }
  async run(placeholderValues) {
    const params = fillPlaceholders(this.query.params, placeholderValues ?? {});
    this.logger.logQuery(this.query.sql, params);
    return await this.queryWithCache(this.query.sql, params, async () => {
      return await this.client(this.query.sql, params, "run");
    });
  }
  mapAllResult(rows, isFromBatch) {
    if (isFromBatch) {
      rows = rows.rows;
    }
    if (!this.fields && !this.customResultMapper) {
      return rows;
    }
    if (this.customResultMapper) {
      return this.customResultMapper(rows);
    }
    return rows.map((row) => {
      return mapResultRow(this.fields, row, this.joinsNotNullableMap);
    });
  }
  async all(placeholderValues) {
    const { query, logger, client } = this;
    const params = fillPlaceholders(query.params, placeholderValues ?? {});
    logger.logQuery(query.sql, params);
    const { rows } = await this.queryWithCache(query.sql, params, async () => {
      return await client(query.sql, params, "all");
    });
    return this.mapAllResult(rows);
  }
  async get(placeholderValues) {
    const { query, logger, client } = this;
    const params = fillPlaceholders(query.params, placeholderValues ?? {});
    logger.logQuery(query.sql, params);
    const clientResult = await this.queryWithCache(query.sql, params, async () => {
      return await client(query.sql, params, "get");
    });
    return this.mapGetResult(clientResult.rows);
  }
  mapGetResult(rows, isFromBatch) {
    if (isFromBatch) {
      rows = rows.rows;
    }
    const row = rows;
    if (!this.fields && !this.customResultMapper) {
      return row;
    }
    if (!row) {
      return;
    }
    if (this.customResultMapper) {
      return this.customResultMapper([rows]);
    }
    return mapResultRow(this.fields, row, this.joinsNotNullableMap);
  }
  async values(placeholderValues) {
    const params = fillPlaceholders(this.query.params, placeholderValues ?? {});
    this.logger.logQuery(this.query.sql, params);
    const clientResult = await this.queryWithCache(this.query.sql, params, async () => {
      return await this.client(this.query.sql, params, "values");
    });
    return clientResult.rows;
  }
  isResponseInArrayMode() {
    return this._isResponseInArrayMode;
  }
}

// ../../ts-spaces/uno-multiplayer/node_modules/drizzle-orm/sqlite-proxy/driver.js
class SqliteRemoteDatabase extends BaseSQLiteDatabase {
  static [entityKind] = "SqliteRemoteDatabase";
  async batch(batch) {
    return this.session.batch(batch);
  }
}
function drizzle(callback, batchCallback, config) {
  const dialect = new SQLiteAsyncDialect({ casing: config?.casing });
  let logger;
  let cache;
  let _batchCallback;
  let _config = {};
  if (batchCallback) {
    if (typeof batchCallback === "function") {
      _batchCallback = batchCallback;
      _config = config ?? {};
    } else {
      _batchCallback = undefined;
      _config = batchCallback;
    }
    if (_config.logger === true) {
      logger = new DefaultLogger;
    } else if (_config.logger !== false) {
      logger = _config.logger;
      cache = _config.cache;
    }
  }
  let schema;
  if (_config.schema) {
    const tablesConfig = extractTablesRelationalConfig(_config.schema, createTableRelationsHelpers);
    schema = {
      fullSchema: _config.schema,
      schema: tablesConfig.tables,
      tableNamesMap: tablesConfig.tableNamesMap
    };
  }
  const session = new SQLiteRemoteSession(callback, dialect, schema, _batchCallback, { logger, cache });
  const db = new SqliteRemoteDatabase("async", dialect, session, schema);
  db.$cache = cache;
  if (db.$cache) {
    db.$cache["invalidate"] = cache?.onMutate;
  }
  return db;
}

// ../../ts-spaces/uno-multiplayer/node_modules/zod/v4/core/core.js
var _a;
function $constructor(name, initializer, params) {
  function init(inst, def) {
    if (!inst._zod) {
      Object.defineProperty(inst, "_zod", {
        value: {
          def,
          constr: _,
          traits: new Set
        },
        enumerable: false
      });
    }
    if (inst._zod.traits.has(name)) {
      return;
    }
    inst._zod.traits.add(name);
    initializer(inst, def);
    const proto = _.prototype;
    const keys = Object.keys(proto);
    for (let i = 0;i < keys.length; i++) {
      const k = keys[i];
      if (!(k in inst)) {
        inst[k] = proto[k].bind(inst);
      }
    }
  }
  const Parent = params?.Parent ?? Object;

  class Definition extends Parent {
  }
  Object.defineProperty(Definition, "name", { value: name });
  function _(def) {
    var _a;
    const inst = params?.Parent ? new Definition : this;
    init(inst, def);
    (_a = inst._zod).deferred ?? (_a.deferred = []);
    for (const fn of inst._zod.deferred) {
      fn();
    }
    return inst;
  }
  Object.defineProperty(_, "init", { value: init });
  Object.defineProperty(_, Symbol.hasInstance, {
    value: (inst) => {
      if (params?.Parent && inst instanceof params.Parent)
        return true;
      return inst?._zod?.traits?.has(name);
    }
  });
  Object.defineProperty(_, "name", { value: name });
  return _;
}
var $brand = Symbol("zod_brand");

class $ZodAsyncError extends Error {
  constructor() {
    super(`Encountered Promise during synchronous parse. Use .parseAsync() instead.`);
  }
}

class $ZodEncodeError extends Error {
  constructor(name) {
    super(`Encountered unidirectional transform during encode: ${name}`);
    this.name = "ZodEncodeError";
  }
}
(_a = globalThis).__zod_globalConfig ?? (_a.__zod_globalConfig = {});
var globalConfig = globalThis.__zod_globalConfig;
function config(newConfig) {
  if (newConfig)
    Object.assign(globalConfig, newConfig);
  return globalConfig;
}
// ../../ts-spaces/uno-multiplayer/node_modules/zod/v4/core/util.js
function getEnumValues(entries) {
  const numericValues = Object.values(entries).filter((v) => typeof v === "number");
  const values = Object.entries(entries).filter(([k, _]) => numericValues.indexOf(+k) === -1).map(([_, v]) => v);
  return values;
}
function jsonStringifyReplacer(_, value) {
  if (typeof value === "bigint")
    return value.toString();
  return value;
}
function cached(getter) {
  const set = false;
  return {
    get value() {
      if (!set) {
        const value = getter();
        Object.defineProperty(this, "value", { value });
        return value;
      }
      throw new Error("cached value already set");
    }
  };
}
function nullish(input) {
  return input === null || input === undefined;
}
function cleanRegex(source) {
  const start = source.startsWith("^") ? 1 : 0;
  const end = source.endsWith("$") ? source.length - 1 : source.length;
  return source.slice(start, end);
}
function floatSafeRemainder(val, step) {
  const ratio = val / step;
  const roundedRatio = Math.round(ratio);
  const tolerance = Number.EPSILON * Math.max(Math.abs(ratio), 1);
  if (Math.abs(ratio - roundedRatio) < tolerance)
    return 0;
  return ratio - roundedRatio;
}
var EVALUATING = /* @__PURE__ */ Symbol("evaluating");
function defineLazy(object, key, getter) {
  let value = undefined;
  Object.defineProperty(object, key, {
    get() {
      if (value === EVALUATING) {
        return;
      }
      if (value === undefined) {
        value = EVALUATING;
        value = getter();
      }
      return value;
    },
    set(v) {
      Object.defineProperty(object, key, {
        value: v
      });
    },
    configurable: true
  });
}
function assignProp(target, prop, value) {
  Object.defineProperty(target, prop, {
    value,
    writable: true,
    enumerable: true,
    configurable: true
  });
}
function mergeDefs(...defs) {
  const mergedDescriptors = {};
  for (const def of defs) {
    const descriptors = Object.getOwnPropertyDescriptors(def);
    Object.assign(mergedDescriptors, descriptors);
  }
  return Object.defineProperties({}, mergedDescriptors);
}
function esc(str) {
  return JSON.stringify(str);
}
function slugify(input) {
  return input.toLowerCase().trim().replace(/[^\w\s-]/g, "").replace(/[\s_-]+/g, "-").replace(/^-+|-+$/g, "");
}
var captureStackTrace = "captureStackTrace" in Error ? Error.captureStackTrace : (..._args) => {};
function isObject(data) {
  return typeof data === "object" && data !== null && !Array.isArray(data);
}
var allowsEval = /* @__PURE__ */ cached(() => {
  if (globalConfig.jitless) {
    return false;
  }
  if (typeof navigator !== "undefined" && navigator?.userAgent?.includes("Cloudflare")) {
    return false;
  }
  try {
    const F = Function;
    new F("");
    return true;
  } catch (_) {
    return false;
  }
});
function isPlainObject(o) {
  if (isObject(o) === false)
    return false;
  const ctor = o.constructor;
  if (ctor === undefined)
    return true;
  if (typeof ctor !== "function")
    return true;
  const prot = ctor.prototype;
  if (isObject(prot) === false)
    return false;
  if (Object.prototype.hasOwnProperty.call(prot, "isPrototypeOf") === false) {
    return false;
  }
  return true;
}
function shallowClone(o) {
  if (isPlainObject(o))
    return { ...o };
  if (Array.isArray(o))
    return [...o];
  if (o instanceof Map)
    return new Map(o);
  if (o instanceof Set)
    return new Set(o);
  return o;
}
var propertyKeyTypes = /* @__PURE__ */ new Set(["string", "number", "symbol"]);
function escapeRegex(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
function clone(inst, def, params) {
  const cl = new inst._zod.constr(def ?? inst._zod.def);
  if (!def || params?.parent)
    cl._zod.parent = inst;
  return cl;
}
function normalizeParams(_params) {
  const params = _params;
  if (!params)
    return {};
  if (typeof params === "string")
    return { error: () => params };
  if (params?.message !== undefined) {
    if (params?.error !== undefined)
      throw new Error("Cannot specify both `message` and `error` params");
    params.error = params.message;
  }
  delete params.message;
  if (typeof params.error === "string")
    return { ...params, error: () => params.error };
  return params;
}
function optionalKeys(shape) {
  return Object.keys(shape).filter((k) => {
    return shape[k]._zod.optin === "optional" && shape[k]._zod.optout === "optional";
  });
}
var NUMBER_FORMAT_RANGES = {
  safeint: [Number.MIN_SAFE_INTEGER, Number.MAX_SAFE_INTEGER],
  int32: [-2147483648, 2147483647],
  uint32: [0, 4294967295],
  float32: [-340282346638528860000000000000000000000, 340282346638528860000000000000000000000],
  float64: [-Number.MAX_VALUE, Number.MAX_VALUE]
};
function pick(schema, mask) {
  const currDef = schema._zod.def;
  const checks = currDef.checks;
  const hasChecks = checks && checks.length > 0;
  if (hasChecks) {
    throw new Error(".pick() cannot be used on object schemas containing refinements");
  }
  const def = mergeDefs(schema._zod.def, {
    get shape() {
      const newShape = {};
      for (const key in mask) {
        if (!(key in currDef.shape)) {
          throw new Error(`Unrecognized key: "${key}"`);
        }
        if (!mask[key])
          continue;
        newShape[key] = currDef.shape[key];
      }
      assignProp(this, "shape", newShape);
      return newShape;
    },
    checks: []
  });
  return clone(schema, def);
}
function omit(schema, mask) {
  const currDef = schema._zod.def;
  const checks = currDef.checks;
  const hasChecks = checks && checks.length > 0;
  if (hasChecks) {
    throw new Error(".omit() cannot be used on object schemas containing refinements");
  }
  const def = mergeDefs(schema._zod.def, {
    get shape() {
      const newShape = { ...schema._zod.def.shape };
      for (const key in mask) {
        if (!(key in currDef.shape)) {
          throw new Error(`Unrecognized key: "${key}"`);
        }
        if (!mask[key])
          continue;
        delete newShape[key];
      }
      assignProp(this, "shape", newShape);
      return newShape;
    },
    checks: []
  });
  return clone(schema, def);
}
function extend(schema, shape) {
  if (!isPlainObject(shape)) {
    throw new Error("Invalid input to extend: expected a plain object");
  }
  const checks = schema._zod.def.checks;
  const hasChecks = checks && checks.length > 0;
  if (hasChecks) {
    const existingShape = schema._zod.def.shape;
    for (const key in shape) {
      if (Object.getOwnPropertyDescriptor(existingShape, key) !== undefined) {
        throw new Error("Cannot overwrite keys on object schemas containing refinements. Use `.safeExtend()` instead.");
      }
    }
  }
  const def = mergeDefs(schema._zod.def, {
    get shape() {
      const _shape = { ...schema._zod.def.shape, ...shape };
      assignProp(this, "shape", _shape);
      return _shape;
    }
  });
  return clone(schema, def);
}
function safeExtend(schema, shape) {
  if (!isPlainObject(shape)) {
    throw new Error("Invalid input to safeExtend: expected a plain object");
  }
  const def = mergeDefs(schema._zod.def, {
    get shape() {
      const _shape = { ...schema._zod.def.shape, ...shape };
      assignProp(this, "shape", _shape);
      return _shape;
    }
  });
  return clone(schema, def);
}
function merge(a, b) {
  if (a._zod.def.checks?.length) {
    throw new Error(".merge() cannot be used on object schemas containing refinements. Use .safeExtend() instead.");
  }
  const def = mergeDefs(a._zod.def, {
    get shape() {
      const _shape = { ...a._zod.def.shape, ...b._zod.def.shape };
      assignProp(this, "shape", _shape);
      return _shape;
    },
    get catchall() {
      return b._zod.def.catchall;
    },
    checks: b._zod.def.checks ?? []
  });
  return clone(a, def);
}
function partial(Class, schema, mask) {
  const currDef = schema._zod.def;
  const checks = currDef.checks;
  const hasChecks = checks && checks.length > 0;
  if (hasChecks) {
    throw new Error(".partial() cannot be used on object schemas containing refinements");
  }
  const def = mergeDefs(schema._zod.def, {
    get shape() {
      const oldShape = schema._zod.def.shape;
      const shape = { ...oldShape };
      if (mask) {
        for (const key in mask) {
          if (!(key in oldShape)) {
            throw new Error(`Unrecognized key: "${key}"`);
          }
          if (!mask[key])
            continue;
          shape[key] = Class ? new Class({
            type: "optional",
            innerType: oldShape[key]
          }) : oldShape[key];
        }
      } else {
        for (const key in oldShape) {
          shape[key] = Class ? new Class({
            type: "optional",
            innerType: oldShape[key]
          }) : oldShape[key];
        }
      }
      assignProp(this, "shape", shape);
      return shape;
    },
    checks: []
  });
  return clone(schema, def);
}
function required(Class, schema, mask) {
  const def = mergeDefs(schema._zod.def, {
    get shape() {
      const oldShape = schema._zod.def.shape;
      const shape = { ...oldShape };
      if (mask) {
        for (const key in mask) {
          if (!(key in shape)) {
            throw new Error(`Unrecognized key: "${key}"`);
          }
          if (!mask[key])
            continue;
          shape[key] = new Class({
            type: "nonoptional",
            innerType: oldShape[key]
          });
        }
      } else {
        for (const key in oldShape) {
          shape[key] = new Class({
            type: "nonoptional",
            innerType: oldShape[key]
          });
        }
      }
      assignProp(this, "shape", shape);
      return shape;
    }
  });
  return clone(schema, def);
}
function aborted(x, startIndex = 0) {
  if (x.aborted === true)
    return true;
  for (let i = startIndex;i < x.issues.length; i++) {
    if (x.issues[i]?.continue !== true) {
      return true;
    }
  }
  return false;
}
function explicitlyAborted(x, startIndex = 0) {
  if (x.aborted === true)
    return true;
  for (let i = startIndex;i < x.issues.length; i++) {
    if (x.issues[i]?.continue === false) {
      return true;
    }
  }
  return false;
}
function prefixIssues(path, issues) {
  return issues.map((iss) => {
    var _a;
    (_a = iss).path ?? (_a.path = []);
    iss.path.unshift(path);
    return iss;
  });
}
function unwrapMessage(message) {
  return typeof message === "string" ? message : message?.message;
}
function finalizeIssue(iss, ctx, config) {
  const message = iss.message ? iss.message : unwrapMessage(iss.inst?._zod.def?.error?.(iss)) ?? unwrapMessage(ctx?.error?.(iss)) ?? unwrapMessage(config.customError?.(iss)) ?? unwrapMessage(config.localeError?.(iss)) ?? "Invalid input";
  const { inst: _inst, continue: _continue, input: _input, ...rest } = iss;
  rest.path ?? (rest.path = []);
  rest.message = message;
  if (ctx?.reportInput) {
    rest.input = _input;
  }
  return rest;
}
function getLengthableOrigin(input) {
  if (Array.isArray(input))
    return "array";
  if (typeof input === "string")
    return "string";
  return "unknown";
}
function issue(...args) {
  const [iss, input, inst] = args;
  if (typeof iss === "string") {
    return {
      message: iss,
      code: "custom",
      input,
      inst
    };
  }
  return { ...iss };
}

// ../../ts-spaces/uno-multiplayer/node_modules/zod/v4/core/errors.js
var initializer = (inst, def) => {
  inst.name = "$ZodError";
  Object.defineProperty(inst, "_zod", {
    value: inst._zod,
    enumerable: false
  });
  Object.defineProperty(inst, "issues", {
    value: def,
    enumerable: false
  });
  inst.message = JSON.stringify(def, jsonStringifyReplacer, 2);
  Object.defineProperty(inst, "toString", {
    value: () => inst.message,
    enumerable: false
  });
};
var $ZodError = $constructor("$ZodError", initializer);
var $ZodRealError = $constructor("$ZodError", initializer, { Parent: Error });
function flattenError(error, mapper = (issue) => issue.message) {
  const fieldErrors = {};
  const formErrors = [];
  for (const sub of error.issues) {
    if (sub.path.length > 0) {
      fieldErrors[sub.path[0]] = fieldErrors[sub.path[0]] || [];
      fieldErrors[sub.path[0]].push(mapper(sub));
    } else {
      formErrors.push(mapper(sub));
    }
  }
  return { formErrors, fieldErrors };
}
function formatError(error, mapper = (issue) => issue.message) {
  const fieldErrors = { _errors: [] };
  const processError = (error, path = []) => {
    for (const issue of error.issues) {
      if (issue.code === "invalid_union" && issue.errors.length) {
        issue.errors.map((issues) => processError({ issues }, [...path, ...issue.path]));
      } else if (issue.code === "invalid_key") {
        processError({ issues: issue.issues }, [...path, ...issue.path]);
      } else if (issue.code === "invalid_element") {
        processError({ issues: issue.issues }, [...path, ...issue.path]);
      } else {
        const fullpath = [...path, ...issue.path];
        if (fullpath.length === 0) {
          fieldErrors._errors.push(mapper(issue));
        } else {
          let curr = fieldErrors;
          let i = 0;
          while (i < fullpath.length) {
            const el = fullpath[i];
            const terminal = i === fullpath.length - 1;
            if (!terminal) {
              curr[el] = curr[el] || { _errors: [] };
            } else {
              curr[el] = curr[el] || { _errors: [] };
              curr[el]._errors.push(mapper(issue));
            }
            curr = curr[el];
            i++;
          }
        }
      }
    }
  };
  processError(error);
  return fieldErrors;
}

// ../../ts-spaces/uno-multiplayer/node_modules/zod/v4/core/parse.js
var _parse = (_Err) => (schema, value, _ctx, _params) => {
  const ctx = _ctx ? { ..._ctx, async: false } : { async: false };
  const result = schema._zod.run({ value, issues: [] }, ctx);
  if (result instanceof Promise) {
    throw new $ZodAsyncError;
  }
  if (result.issues.length) {
    const e = new (_params?.Err ?? _Err)(result.issues.map((iss) => finalizeIssue(iss, ctx, config())));
    captureStackTrace(e, _params?.callee);
    throw e;
  }
  return result.value;
};
var _parseAsync = (_Err) => async (schema, value, _ctx, params) => {
  const ctx = _ctx ? { ..._ctx, async: true } : { async: true };
  let result = schema._zod.run({ value, issues: [] }, ctx);
  if (result instanceof Promise)
    result = await result;
  if (result.issues.length) {
    const e = new (params?.Err ?? _Err)(result.issues.map((iss) => finalizeIssue(iss, ctx, config())));
    captureStackTrace(e, params?.callee);
    throw e;
  }
  return result.value;
};
var _safeParse = (_Err) => (schema, value, _ctx) => {
  const ctx = _ctx ? { ..._ctx, async: false } : { async: false };
  const result = schema._zod.run({ value, issues: [] }, ctx);
  if (result instanceof Promise) {
    throw new $ZodAsyncError;
  }
  return result.issues.length ? {
    success: false,
    error: new (_Err ?? $ZodError)(result.issues.map((iss) => finalizeIssue(iss, ctx, config())))
  } : { success: true, data: result.value };
};
var safeParse = /* @__PURE__ */ _safeParse($ZodRealError);
var _safeParseAsync = (_Err) => async (schema, value, _ctx) => {
  const ctx = _ctx ? { ..._ctx, async: true } : { async: true };
  let result = schema._zod.run({ value, issues: [] }, ctx);
  if (result instanceof Promise)
    result = await result;
  return result.issues.length ? {
    success: false,
    error: new _Err(result.issues.map((iss) => finalizeIssue(iss, ctx, config())))
  } : { success: true, data: result.value };
};
var safeParseAsync = /* @__PURE__ */ _safeParseAsync($ZodRealError);
var _encode = (_Err) => (schema, value, _ctx) => {
  const ctx = _ctx ? { ..._ctx, direction: "backward" } : { direction: "backward" };
  return _parse(_Err)(schema, value, ctx);
};
var _decode = (_Err) => (schema, value, _ctx) => {
  return _parse(_Err)(schema, value, _ctx);
};
var _encodeAsync = (_Err) => async (schema, value, _ctx) => {
  const ctx = _ctx ? { ..._ctx, direction: "backward" } : { direction: "backward" };
  return _parseAsync(_Err)(schema, value, ctx);
};
var _decodeAsync = (_Err) => async (schema, value, _ctx) => {
  return _parseAsync(_Err)(schema, value, _ctx);
};
var _safeEncode = (_Err) => (schema, value, _ctx) => {
  const ctx = _ctx ? { ..._ctx, direction: "backward" } : { direction: "backward" };
  return _safeParse(_Err)(schema, value, ctx);
};
var _safeDecode = (_Err) => (schema, value, _ctx) => {
  return _safeParse(_Err)(schema, value, _ctx);
};
var _safeEncodeAsync = (_Err) => async (schema, value, _ctx) => {
  const ctx = _ctx ? { ..._ctx, direction: "backward" } : { direction: "backward" };
  return _safeParseAsync(_Err)(schema, value, ctx);
};
var _safeDecodeAsync = (_Err) => async (schema, value, _ctx) => {
  return _safeParseAsync(_Err)(schema, value, _ctx);
};
// ../../ts-spaces/uno-multiplayer/node_modules/zod/v4/core/regexes.js
var cuid = /^[cC][0-9a-z]{6,}$/;
var cuid2 = /^[0-9a-z]+$/;
var ulid = /^[0-9A-HJKMNP-TV-Za-hjkmnp-tv-z]{26}$/;
var xid = /^[0-9a-vA-V]{20}$/;
var ksuid = /^[A-Za-z0-9]{27}$/;
var nanoid = /^[a-zA-Z0-9_-]{21}$/;
var duration = /^P(?:(\d+W)|(?!.*W)(?=\d|T\d)(\d+Y)?(\d+M)?(\d+D)?(T(?=\d)(\d+H)?(\d+M)?(\d+([.,]\d+)?S)?)?)$/;
var guid = /^([0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12})$/;
var uuid = (version) => {
  if (!version)
    return /^([0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[1-8][0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}|00000000-0000-0000-0000-000000000000|ffffffff-ffff-ffff-ffff-ffffffffffff)$/;
  return new RegExp(`^([0-9a-fA-F]{8}-[0-9a-fA-F]{4}-${version}[0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12})$`);
};
var email = /^(?!\.)(?!.*\.\.)([A-Za-z0-9_'+\-\.]*)[A-Za-z0-9_+-]@([A-Za-z0-9][A-Za-z0-9\-]*\.)+[A-Za-z]{2,}$/;
var _emoji = `^(\\p{Extended_Pictographic}|\\p{Emoji_Component})+$`;
function emoji() {
  return new RegExp(_emoji, "u");
}
var ipv4 = /^(?:(?:25[0-5]|2[0-4][0-9]|1[0-9][0-9]|[1-9][0-9]|[0-9])\.){3}(?:25[0-5]|2[0-4][0-9]|1[0-9][0-9]|[1-9][0-9]|[0-9])$/;
var ipv6 = /^(([0-9a-fA-F]{1,4}:){7}[0-9a-fA-F]{1,4}|([0-9a-fA-F]{1,4}:){1,7}:|([0-9a-fA-F]{1,4}:){1,6}:[0-9a-fA-F]{1,4}|([0-9a-fA-F]{1,4}:){1,5}(:[0-9a-fA-F]{1,4}){1,2}|([0-9a-fA-F]{1,4}:){1,4}(:[0-9a-fA-F]{1,4}){1,3}|([0-9a-fA-F]{1,4}:){1,3}(:[0-9a-fA-F]{1,4}){1,4}|([0-9a-fA-F]{1,4}:){1,2}(:[0-9a-fA-F]{1,4}){1,5}|[0-9a-fA-F]{1,4}:((:[0-9a-fA-F]{1,4}){1,6})|:((:[0-9a-fA-F]{1,4}){1,7}|:))$/;
var cidrv4 = /^((25[0-5]|2[0-4][0-9]|1[0-9][0-9]|[1-9][0-9]|[0-9])\.){3}(25[0-5]|2[0-4][0-9]|1[0-9][0-9]|[1-9][0-9]|[0-9])\/([0-9]|[1-2][0-9]|3[0-2])$/;
var cidrv6 = /^(([0-9a-fA-F]{1,4}:){7}[0-9a-fA-F]{1,4}|::|([0-9a-fA-F]{1,4})?::([0-9a-fA-F]{1,4}:?){0,6})\/(12[0-8]|1[01][0-9]|[1-9]?[0-9])$/;
var base64 = /^$|^(?:[0-9a-zA-Z+/]{4})*(?:(?:[0-9a-zA-Z+/]{2}==)|(?:[0-9a-zA-Z+/]{3}=))?$/;
var base64url = /^[A-Za-z0-9_-]*$/;
var httpProtocol = /^https?$/;
var e164 = /^\+[1-9]\d{6,14}$/;
var dateSource = `(?:(?:\\d\\d[2468][048]|\\d\\d[13579][26]|\\d\\d0[48]|[02468][048]00|[13579][26]00)-02-29|\\d{4}-(?:(?:0[13578]|1[02])-(?:0[1-9]|[12]\\d|3[01])|(?:0[469]|11)-(?:0[1-9]|[12]\\d|30)|(?:02)-(?:0[1-9]|1\\d|2[0-8])))`;
var date = /* @__PURE__ */ new RegExp(`^${dateSource}$`);
function timeSource(args) {
  const hhmm = `(?:[01]\\d|2[0-3]):[0-5]\\d`;
  const regex = typeof args.precision === "number" ? args.precision === -1 ? `${hhmm}` : args.precision === 0 ? `${hhmm}:[0-5]\\d` : `${hhmm}:[0-5]\\d\\.\\d{${args.precision}}` : `${hhmm}(?::[0-5]\\d(?:\\.\\d+)?)?`;
  return regex;
}
function time(args) {
  return new RegExp(`^${timeSource(args)}$`);
}
function datetime(args) {
  const time = timeSource({ precision: args.precision });
  const opts = ["Z"];
  if (args.local)
    opts.push("");
  if (args.offset)
    opts.push(`([+-](?:[01]\\d|2[0-3]):[0-5]\\d)`);
  const timeRegex = `${time}(?:${opts.join("|")})`;
  return new RegExp(`^${dateSource}T(?:${timeRegex})$`);
}
var string = (params) => {
  const regex = params ? `[\\s\\S]{${params?.minimum ?? 0},${params?.maximum ?? ""}}` : `[\\s\\S]*`;
  return new RegExp(`^${regex}$`);
};
var integer2 = /^-?\d+$/;
var number = /^-?\d+(?:\.\d+)?$/;
var boolean = /^(?:true|false)$/i;
var lowercase = /^[^A-Z]*$/;
var uppercase = /^[^a-z]*$/;

// ../../ts-spaces/uno-multiplayer/node_modules/zod/v4/core/checks.js
var $ZodCheck = /* @__PURE__ */ $constructor("$ZodCheck", (inst, def) => {
  var _a;
  inst._zod ?? (inst._zod = {});
  inst._zod.def = def;
  (_a = inst._zod).onattach ?? (_a.onattach = []);
});
var numericOriginMap = {
  number: "number",
  bigint: "bigint",
  object: "date"
};
var $ZodCheckLessThan = /* @__PURE__ */ $constructor("$ZodCheckLessThan", (inst, def) => {
  $ZodCheck.init(inst, def);
  const origin = numericOriginMap[typeof def.value];
  inst._zod.onattach.push((inst) => {
    const bag = inst._zod.bag;
    const curr = (def.inclusive ? bag.maximum : bag.exclusiveMaximum) ?? Number.POSITIVE_INFINITY;
    if (def.value < curr) {
      if (def.inclusive)
        bag.maximum = def.value;
      else
        bag.exclusiveMaximum = def.value;
    }
  });
  inst._zod.check = (payload) => {
    if (def.inclusive ? payload.value <= def.value : payload.value < def.value) {
      return;
    }
    payload.issues.push({
      origin,
      code: "too_big",
      maximum: typeof def.value === "object" ? def.value.getTime() : def.value,
      input: payload.value,
      inclusive: def.inclusive,
      inst,
      continue: !def.abort
    });
  };
});
var $ZodCheckGreaterThan = /* @__PURE__ */ $constructor("$ZodCheckGreaterThan", (inst, def) => {
  $ZodCheck.init(inst, def);
  const origin = numericOriginMap[typeof def.value];
  inst._zod.onattach.push((inst) => {
    const bag = inst._zod.bag;
    const curr = (def.inclusive ? bag.minimum : bag.exclusiveMinimum) ?? Number.NEGATIVE_INFINITY;
    if (def.value > curr) {
      if (def.inclusive)
        bag.minimum = def.value;
      else
        bag.exclusiveMinimum = def.value;
    }
  });
  inst._zod.check = (payload) => {
    if (def.inclusive ? payload.value >= def.value : payload.value > def.value) {
      return;
    }
    payload.issues.push({
      origin,
      code: "too_small",
      minimum: typeof def.value === "object" ? def.value.getTime() : def.value,
      input: payload.value,
      inclusive: def.inclusive,
      inst,
      continue: !def.abort
    });
  };
});
var $ZodCheckMultipleOf = /* @__PURE__ */ $constructor("$ZodCheckMultipleOf", (inst, def) => {
  $ZodCheck.init(inst, def);
  inst._zod.onattach.push((inst) => {
    var _a;
    (_a = inst._zod.bag).multipleOf ?? (_a.multipleOf = def.value);
  });
  inst._zod.check = (payload) => {
    if (typeof payload.value !== typeof def.value)
      throw new Error("Cannot mix number and bigint in multiple_of check.");
    const isMultiple = typeof payload.value === "bigint" ? payload.value % def.value === BigInt(0) : floatSafeRemainder(payload.value, def.value) === 0;
    if (isMultiple)
      return;
    payload.issues.push({
      origin: typeof payload.value,
      code: "not_multiple_of",
      divisor: def.value,
      input: payload.value,
      inst,
      continue: !def.abort
    });
  };
});
var $ZodCheckNumberFormat = /* @__PURE__ */ $constructor("$ZodCheckNumberFormat", (inst, def) => {
  $ZodCheck.init(inst, def);
  def.format = def.format || "float64";
  const isInt = def.format?.includes("int");
  const origin = isInt ? "int" : "number";
  const [minimum, maximum] = NUMBER_FORMAT_RANGES[def.format];
  inst._zod.onattach.push((inst) => {
    const bag = inst._zod.bag;
    bag.format = def.format;
    bag.minimum = minimum;
    bag.maximum = maximum;
    if (isInt)
      bag.pattern = integer2;
  });
  inst._zod.check = (payload) => {
    const input = payload.value;
    if (isInt) {
      if (!Number.isInteger(input)) {
        payload.issues.push({
          expected: origin,
          format: def.format,
          code: "invalid_type",
          continue: false,
          input,
          inst
        });
        return;
      }
      if (!Number.isSafeInteger(input)) {
        if (input > 0) {
          payload.issues.push({
            input,
            code: "too_big",
            maximum: Number.MAX_SAFE_INTEGER,
            note: "Integers must be within the safe integer range.",
            inst,
            origin,
            inclusive: true,
            continue: !def.abort
          });
        } else {
          payload.issues.push({
            input,
            code: "too_small",
            minimum: Number.MIN_SAFE_INTEGER,
            note: "Integers must be within the safe integer range.",
            inst,
            origin,
            inclusive: true,
            continue: !def.abort
          });
        }
        return;
      }
    }
    if (input < minimum) {
      payload.issues.push({
        origin: "number",
        input,
        code: "too_small",
        minimum,
        inclusive: true,
        inst,
        continue: !def.abort
      });
    }
    if (input > maximum) {
      payload.issues.push({
        origin: "number",
        input,
        code: "too_big",
        maximum,
        inclusive: true,
        inst,
        continue: !def.abort
      });
    }
  };
});
var $ZodCheckMaxLength = /* @__PURE__ */ $constructor("$ZodCheckMaxLength", (inst, def) => {
  var _a;
  $ZodCheck.init(inst, def);
  (_a = inst._zod.def).when ?? (_a.when = (payload) => {
    const val = payload.value;
    return !nullish(val) && val.length !== undefined;
  });
  inst._zod.onattach.push((inst) => {
    const curr = inst._zod.bag.maximum ?? Number.POSITIVE_INFINITY;
    if (def.maximum < curr)
      inst._zod.bag.maximum = def.maximum;
  });
  inst._zod.check = (payload) => {
    const input = payload.value;
    const length = input.length;
    if (length <= def.maximum)
      return;
    const origin = getLengthableOrigin(input);
    payload.issues.push({
      origin,
      code: "too_big",
      maximum: def.maximum,
      inclusive: true,
      input,
      inst,
      continue: !def.abort
    });
  };
});
var $ZodCheckMinLength = /* @__PURE__ */ $constructor("$ZodCheckMinLength", (inst, def) => {
  var _a;
  $ZodCheck.init(inst, def);
  (_a = inst._zod.def).when ?? (_a.when = (payload) => {
    const val = payload.value;
    return !nullish(val) && val.length !== undefined;
  });
  inst._zod.onattach.push((inst) => {
    const curr = inst._zod.bag.minimum ?? Number.NEGATIVE_INFINITY;
    if (def.minimum > curr)
      inst._zod.bag.minimum = def.minimum;
  });
  inst._zod.check = (payload) => {
    const input = payload.value;
    const length = input.length;
    if (length >= def.minimum)
      return;
    const origin = getLengthableOrigin(input);
    payload.issues.push({
      origin,
      code: "too_small",
      minimum: def.minimum,
      inclusive: true,
      input,
      inst,
      continue: !def.abort
    });
  };
});
var $ZodCheckLengthEquals = /* @__PURE__ */ $constructor("$ZodCheckLengthEquals", (inst, def) => {
  var _a;
  $ZodCheck.init(inst, def);
  (_a = inst._zod.def).when ?? (_a.when = (payload) => {
    const val = payload.value;
    return !nullish(val) && val.length !== undefined;
  });
  inst._zod.onattach.push((inst) => {
    const bag = inst._zod.bag;
    bag.minimum = def.length;
    bag.maximum = def.length;
    bag.length = def.length;
  });
  inst._zod.check = (payload) => {
    const input = payload.value;
    const length = input.length;
    if (length === def.length)
      return;
    const origin = getLengthableOrigin(input);
    const tooBig = length > def.length;
    payload.issues.push({
      origin,
      ...tooBig ? { code: "too_big", maximum: def.length } : { code: "too_small", minimum: def.length },
      inclusive: true,
      exact: true,
      input: payload.value,
      inst,
      continue: !def.abort
    });
  };
});
var $ZodCheckStringFormat = /* @__PURE__ */ $constructor("$ZodCheckStringFormat", (inst, def) => {
  var _a, _b;
  $ZodCheck.init(inst, def);
  inst._zod.onattach.push((inst) => {
    const bag = inst._zod.bag;
    bag.format = def.format;
    if (def.pattern) {
      bag.patterns ?? (bag.patterns = new Set);
      bag.patterns.add(def.pattern);
    }
  });
  if (def.pattern)
    (_a = inst._zod).check ?? (_a.check = (payload) => {
      def.pattern.lastIndex = 0;
      if (def.pattern.test(payload.value))
        return;
      payload.issues.push({
        origin: "string",
        code: "invalid_format",
        format: def.format,
        input: payload.value,
        ...def.pattern ? { pattern: def.pattern.toString() } : {},
        inst,
        continue: !def.abort
      });
    });
  else
    (_b = inst._zod).check ?? (_b.check = () => {});
});
var $ZodCheckRegex = /* @__PURE__ */ $constructor("$ZodCheckRegex", (inst, def) => {
  $ZodCheckStringFormat.init(inst, def);
  inst._zod.check = (payload) => {
    def.pattern.lastIndex = 0;
    if (def.pattern.test(payload.value))
      return;
    payload.issues.push({
      origin: "string",
      code: "invalid_format",
      format: "regex",
      input: payload.value,
      pattern: def.pattern.toString(),
      inst,
      continue: !def.abort
    });
  };
});
var $ZodCheckLowerCase = /* @__PURE__ */ $constructor("$ZodCheckLowerCase", (inst, def) => {
  def.pattern ?? (def.pattern = lowercase);
  $ZodCheckStringFormat.init(inst, def);
});
var $ZodCheckUpperCase = /* @__PURE__ */ $constructor("$ZodCheckUpperCase", (inst, def) => {
  def.pattern ?? (def.pattern = uppercase);
  $ZodCheckStringFormat.init(inst, def);
});
var $ZodCheckIncludes = /* @__PURE__ */ $constructor("$ZodCheckIncludes", (inst, def) => {
  $ZodCheck.init(inst, def);
  const escapedRegex = escapeRegex(def.includes);
  const pattern = new RegExp(typeof def.position === "number" ? `^.{${def.position}}${escapedRegex}` : escapedRegex);
  def.pattern = pattern;
  inst._zod.onattach.push((inst) => {
    const bag = inst._zod.bag;
    bag.patterns ?? (bag.patterns = new Set);
    bag.patterns.add(pattern);
  });
  inst._zod.check = (payload) => {
    if (payload.value.includes(def.includes, def.position))
      return;
    payload.issues.push({
      origin: "string",
      code: "invalid_format",
      format: "includes",
      includes: def.includes,
      input: payload.value,
      inst,
      continue: !def.abort
    });
  };
});
var $ZodCheckStartsWith = /* @__PURE__ */ $constructor("$ZodCheckStartsWith", (inst, def) => {
  $ZodCheck.init(inst, def);
  const pattern = new RegExp(`^${escapeRegex(def.prefix)}.*`);
  def.pattern ?? (def.pattern = pattern);
  inst._zod.onattach.push((inst) => {
    const bag = inst._zod.bag;
    bag.patterns ?? (bag.patterns = new Set);
    bag.patterns.add(pattern);
  });
  inst._zod.check = (payload) => {
    if (payload.value.startsWith(def.prefix))
      return;
    payload.issues.push({
      origin: "string",
      code: "invalid_format",
      format: "starts_with",
      prefix: def.prefix,
      input: payload.value,
      inst,
      continue: !def.abort
    });
  };
});
var $ZodCheckEndsWith = /* @__PURE__ */ $constructor("$ZodCheckEndsWith", (inst, def) => {
  $ZodCheck.init(inst, def);
  const pattern = new RegExp(`.*${escapeRegex(def.suffix)}$`);
  def.pattern ?? (def.pattern = pattern);
  inst._zod.onattach.push((inst) => {
    const bag = inst._zod.bag;
    bag.patterns ?? (bag.patterns = new Set);
    bag.patterns.add(pattern);
  });
  inst._zod.check = (payload) => {
    if (payload.value.endsWith(def.suffix))
      return;
    payload.issues.push({
      origin: "string",
      code: "invalid_format",
      format: "ends_with",
      suffix: def.suffix,
      input: payload.value,
      inst,
      continue: !def.abort
    });
  };
});
var $ZodCheckOverwrite = /* @__PURE__ */ $constructor("$ZodCheckOverwrite", (inst, def) => {
  $ZodCheck.init(inst, def);
  inst._zod.check = (payload) => {
    payload.value = def.tx(payload.value);
  };
});

// ../../ts-spaces/uno-multiplayer/node_modules/zod/v4/core/doc.js
class Doc {
  constructor(args = []) {
    this.content = [];
    this.indent = 0;
    if (this)
      this.args = args;
  }
  indented(fn) {
    this.indent += 1;
    fn(this);
    this.indent -= 1;
  }
  write(arg) {
    if (typeof arg === "function") {
      arg(this, { execution: "sync" });
      arg(this, { execution: "async" });
      return;
    }
    const content = arg;
    const lines = content.split(`
`).filter((x) => x);
    const minIndent = Math.min(...lines.map((x) => x.length - x.trimStart().length));
    const dedented = lines.map((x) => x.slice(minIndent)).map((x) => " ".repeat(this.indent * 2) + x);
    for (const line of dedented) {
      this.content.push(line);
    }
  }
  compile() {
    const F = Function;
    const args = this?.args;
    const content = this?.content ?? [``];
    const lines = [...content.map((x) => `  ${x}`)];
    return new F(...args, lines.join(`
`));
  }
}

// ../../ts-spaces/uno-multiplayer/node_modules/zod/v4/core/versions.js
var version2 = {
  major: 4,
  minor: 4,
  patch: 3
};

// ../../ts-spaces/uno-multiplayer/node_modules/zod/v4/core/schemas.js
var $ZodType = /* @__PURE__ */ $constructor("$ZodType", (inst, def) => {
  var _a;
  inst ?? (inst = {});
  inst._zod.def = def;
  inst._zod.bag = inst._zod.bag || {};
  inst._zod.version = version2;
  const checks = [...inst._zod.def.checks ?? []];
  if (inst._zod.traits.has("$ZodCheck")) {
    checks.unshift(inst);
  }
  for (const ch of checks) {
    for (const fn of ch._zod.onattach) {
      fn(inst);
    }
  }
  if (checks.length === 0) {
    (_a = inst._zod).deferred ?? (_a.deferred = []);
    inst._zod.deferred?.push(() => {
      inst._zod.run = inst._zod.parse;
    });
  } else {
    const runChecks = (payload, checks, ctx) => {
      let isAborted = aborted(payload);
      let asyncResult;
      for (const ch of checks) {
        if (ch._zod.def.when) {
          if (explicitlyAborted(payload))
            continue;
          const shouldRun = ch._zod.def.when(payload);
          if (!shouldRun)
            continue;
        } else if (isAborted) {
          continue;
        }
        const currLen = payload.issues.length;
        const _ = ch._zod.check(payload);
        if (_ instanceof Promise && ctx?.async === false) {
          throw new $ZodAsyncError;
        }
        if (asyncResult || _ instanceof Promise) {
          asyncResult = (asyncResult ?? Promise.resolve()).then(async () => {
            await _;
            const nextLen = payload.issues.length;
            if (nextLen === currLen)
              return;
            if (!isAborted)
              isAborted = aborted(payload, currLen);
          });
        } else {
          const nextLen = payload.issues.length;
          if (nextLen === currLen)
            continue;
          if (!isAborted)
            isAborted = aborted(payload, currLen);
        }
      }
      if (asyncResult) {
        return asyncResult.then(() => {
          return payload;
        });
      }
      return payload;
    };
    const handleCanaryResult = (canary, payload, ctx) => {
      if (aborted(canary)) {
        canary.aborted = true;
        return canary;
      }
      const checkResult = runChecks(payload, checks, ctx);
      if (checkResult instanceof Promise) {
        if (ctx.async === false)
          throw new $ZodAsyncError;
        return checkResult.then((checkResult) => inst._zod.parse(checkResult, ctx));
      }
      return inst._zod.parse(checkResult, ctx);
    };
    inst._zod.run = (payload, ctx) => {
      if (ctx.skipChecks) {
        return inst._zod.parse(payload, ctx);
      }
      if (ctx.direction === "backward") {
        const canary = inst._zod.parse({ value: payload.value, issues: [] }, { ...ctx, skipChecks: true });
        if (canary instanceof Promise) {
          return canary.then((canary) => {
            return handleCanaryResult(canary, payload, ctx);
          });
        }
        return handleCanaryResult(canary, payload, ctx);
      }
      const result = inst._zod.parse(payload, ctx);
      if (result instanceof Promise) {
        if (ctx.async === false)
          throw new $ZodAsyncError;
        return result.then((result) => runChecks(result, checks, ctx));
      }
      return runChecks(result, checks, ctx);
    };
  }
  defineLazy(inst, "~standard", () => ({
    validate: (value) => {
      try {
        const r = safeParse(inst, value);
        return r.success ? { value: r.data } : { issues: r.error?.issues };
      } catch (_) {
        return safeParseAsync(inst, value).then((r) => r.success ? { value: r.data } : { issues: r.error?.issues });
      }
    },
    vendor: "zod",
    version: 1
  }));
});
var $ZodString = /* @__PURE__ */ $constructor("$ZodString", (inst, def) => {
  $ZodType.init(inst, def);
  inst._zod.pattern = [...inst?._zod.bag?.patterns ?? []].pop() ?? string(inst._zod.bag);
  inst._zod.parse = (payload, _) => {
    if (def.coerce)
      try {
        payload.value = String(payload.value);
      } catch (_) {}
    if (typeof payload.value === "string")
      return payload;
    payload.issues.push({
      expected: "string",
      code: "invalid_type",
      input: payload.value,
      inst
    });
    return payload;
  };
});
var $ZodStringFormat = /* @__PURE__ */ $constructor("$ZodStringFormat", (inst, def) => {
  $ZodCheckStringFormat.init(inst, def);
  $ZodString.init(inst, def);
});
var $ZodGUID = /* @__PURE__ */ $constructor("$ZodGUID", (inst, def) => {
  def.pattern ?? (def.pattern = guid);
  $ZodStringFormat.init(inst, def);
});
var $ZodUUID = /* @__PURE__ */ $constructor("$ZodUUID", (inst, def) => {
  if (def.version) {
    const versionMap = {
      v1: 1,
      v2: 2,
      v3: 3,
      v4: 4,
      v5: 5,
      v6: 6,
      v7: 7,
      v8: 8
    };
    const v = versionMap[def.version];
    if (v === undefined)
      throw new Error(`Invalid UUID version: "${def.version}"`);
    def.pattern ?? (def.pattern = uuid(v));
  } else
    def.pattern ?? (def.pattern = uuid());
  $ZodStringFormat.init(inst, def);
});
var $ZodEmail = /* @__PURE__ */ $constructor("$ZodEmail", (inst, def) => {
  def.pattern ?? (def.pattern = email);
  $ZodStringFormat.init(inst, def);
});
var $ZodURL = /* @__PURE__ */ $constructor("$ZodURL", (inst, def) => {
  $ZodStringFormat.init(inst, def);
  inst._zod.check = (payload) => {
    try {
      const trimmed = payload.value.trim();
      if (!def.normalize && def.protocol?.source === httpProtocol.source) {
        if (!/^https?:\/\//i.test(trimmed)) {
          payload.issues.push({
            code: "invalid_format",
            format: "url",
            note: "Invalid URL format",
            input: payload.value,
            inst,
            continue: !def.abort
          });
          return;
        }
      }
      const url = new URL(trimmed);
      if (def.hostname) {
        def.hostname.lastIndex = 0;
        if (!def.hostname.test(url.hostname)) {
          payload.issues.push({
            code: "invalid_format",
            format: "url",
            note: "Invalid hostname",
            pattern: def.hostname.source,
            input: payload.value,
            inst,
            continue: !def.abort
          });
        }
      }
      if (def.protocol) {
        def.protocol.lastIndex = 0;
        if (!def.protocol.test(url.protocol.endsWith(":") ? url.protocol.slice(0, -1) : url.protocol)) {
          payload.issues.push({
            code: "invalid_format",
            format: "url",
            note: "Invalid protocol",
            pattern: def.protocol.source,
            input: payload.value,
            inst,
            continue: !def.abort
          });
        }
      }
      if (def.normalize) {
        payload.value = url.href;
      } else {
        payload.value = trimmed;
      }
      return;
    } catch (_) {
      payload.issues.push({
        code: "invalid_format",
        format: "url",
        input: payload.value,
        inst,
        continue: !def.abort
      });
    }
  };
});
var $ZodEmoji = /* @__PURE__ */ $constructor("$ZodEmoji", (inst, def) => {
  def.pattern ?? (def.pattern = emoji());
  $ZodStringFormat.init(inst, def);
});
var $ZodNanoID = /* @__PURE__ */ $constructor("$ZodNanoID", (inst, def) => {
  def.pattern ?? (def.pattern = nanoid);
  $ZodStringFormat.init(inst, def);
});
var $ZodCUID = /* @__PURE__ */ $constructor("$ZodCUID", (inst, def) => {
  def.pattern ?? (def.pattern = cuid);
  $ZodStringFormat.init(inst, def);
});
var $ZodCUID2 = /* @__PURE__ */ $constructor("$ZodCUID2", (inst, def) => {
  def.pattern ?? (def.pattern = cuid2);
  $ZodStringFormat.init(inst, def);
});
var $ZodULID = /* @__PURE__ */ $constructor("$ZodULID", (inst, def) => {
  def.pattern ?? (def.pattern = ulid);
  $ZodStringFormat.init(inst, def);
});
var $ZodXID = /* @__PURE__ */ $constructor("$ZodXID", (inst, def) => {
  def.pattern ?? (def.pattern = xid);
  $ZodStringFormat.init(inst, def);
});
var $ZodKSUID = /* @__PURE__ */ $constructor("$ZodKSUID", (inst, def) => {
  def.pattern ?? (def.pattern = ksuid);
  $ZodStringFormat.init(inst, def);
});
var $ZodISODateTime = /* @__PURE__ */ $constructor("$ZodISODateTime", (inst, def) => {
  def.pattern ?? (def.pattern = datetime(def));
  $ZodStringFormat.init(inst, def);
});
var $ZodISODate = /* @__PURE__ */ $constructor("$ZodISODate", (inst, def) => {
  def.pattern ?? (def.pattern = date);
  $ZodStringFormat.init(inst, def);
});
var $ZodISOTime = /* @__PURE__ */ $constructor("$ZodISOTime", (inst, def) => {
  def.pattern ?? (def.pattern = time(def));
  $ZodStringFormat.init(inst, def);
});
var $ZodISODuration = /* @__PURE__ */ $constructor("$ZodISODuration", (inst, def) => {
  def.pattern ?? (def.pattern = duration);
  $ZodStringFormat.init(inst, def);
});
var $ZodIPv4 = /* @__PURE__ */ $constructor("$ZodIPv4", (inst, def) => {
  def.pattern ?? (def.pattern = ipv4);
  $ZodStringFormat.init(inst, def);
  inst._zod.bag.format = `ipv4`;
});
var $ZodIPv6 = /* @__PURE__ */ $constructor("$ZodIPv6", (inst, def) => {
  def.pattern ?? (def.pattern = ipv6);
  $ZodStringFormat.init(inst, def);
  inst._zod.bag.format = `ipv6`;
  inst._zod.check = (payload) => {
    try {
      new URL(`http://[${payload.value}]`);
    } catch {
      payload.issues.push({
        code: "invalid_format",
        format: "ipv6",
        input: payload.value,
        inst,
        continue: !def.abort
      });
    }
  };
});
var $ZodCIDRv4 = /* @__PURE__ */ $constructor("$ZodCIDRv4", (inst, def) => {
  def.pattern ?? (def.pattern = cidrv4);
  $ZodStringFormat.init(inst, def);
});
var $ZodCIDRv6 = /* @__PURE__ */ $constructor("$ZodCIDRv6", (inst, def) => {
  def.pattern ?? (def.pattern = cidrv6);
  $ZodStringFormat.init(inst, def);
  inst._zod.check = (payload) => {
    const parts = payload.value.split("/");
    try {
      if (parts.length !== 2)
        throw new Error;
      const [address, prefix] = parts;
      if (!prefix)
        throw new Error;
      const prefixNum = Number(prefix);
      if (`${prefixNum}` !== prefix)
        throw new Error;
      if (prefixNum < 0 || prefixNum > 128)
        throw new Error;
      new URL(`http://[${address}]`);
    } catch {
      payload.issues.push({
        code: "invalid_format",
        format: "cidrv6",
        input: payload.value,
        inst,
        continue: !def.abort
      });
    }
  };
});
function isValidBase64(data) {
  if (data === "")
    return true;
  if (/\s/.test(data))
    return false;
  if (data.length % 4 !== 0)
    return false;
  try {
    atob(data);
    return true;
  } catch {
    return false;
  }
}
var $ZodBase64 = /* @__PURE__ */ $constructor("$ZodBase64", (inst, def) => {
  def.pattern ?? (def.pattern = base64);
  $ZodStringFormat.init(inst, def);
  inst._zod.bag.contentEncoding = "base64";
  inst._zod.check = (payload) => {
    if (isValidBase64(payload.value))
      return;
    payload.issues.push({
      code: "invalid_format",
      format: "base64",
      input: payload.value,
      inst,
      continue: !def.abort
    });
  };
});
function isValidBase64URL(data) {
  if (!base64url.test(data))
    return false;
  const base64 = data.replace(/[-_]/g, (c) => c === "-" ? "+" : "/");
  const padded = base64.padEnd(Math.ceil(base64.length / 4) * 4, "=");
  return isValidBase64(padded);
}
var $ZodBase64URL = /* @__PURE__ */ $constructor("$ZodBase64URL", (inst, def) => {
  def.pattern ?? (def.pattern = base64url);
  $ZodStringFormat.init(inst, def);
  inst._zod.bag.contentEncoding = "base64url";
  inst._zod.check = (payload) => {
    if (isValidBase64URL(payload.value))
      return;
    payload.issues.push({
      code: "invalid_format",
      format: "base64url",
      input: payload.value,
      inst,
      continue: !def.abort
    });
  };
});
var $ZodE164 = /* @__PURE__ */ $constructor("$ZodE164", (inst, def) => {
  def.pattern ?? (def.pattern = e164);
  $ZodStringFormat.init(inst, def);
});
function isValidJWT(token, algorithm = null) {
  try {
    const tokensParts = token.split(".");
    if (tokensParts.length !== 3)
      return false;
    const [header] = tokensParts;
    if (!header)
      return false;
    const parsedHeader = JSON.parse(atob(header));
    if ("typ" in parsedHeader && parsedHeader?.typ !== "JWT")
      return false;
    if (!parsedHeader.alg)
      return false;
    if (algorithm && (!("alg" in parsedHeader) || parsedHeader.alg !== algorithm))
      return false;
    return true;
  } catch {
    return false;
  }
}
var $ZodJWT = /* @__PURE__ */ $constructor("$ZodJWT", (inst, def) => {
  $ZodStringFormat.init(inst, def);
  inst._zod.check = (payload) => {
    if (isValidJWT(payload.value, def.alg))
      return;
    payload.issues.push({
      code: "invalid_format",
      format: "jwt",
      input: payload.value,
      inst,
      continue: !def.abort
    });
  };
});
var $ZodNumber = /* @__PURE__ */ $constructor("$ZodNumber", (inst, def) => {
  $ZodType.init(inst, def);
  inst._zod.pattern = inst._zod.bag.pattern ?? number;
  inst._zod.parse = (payload, _ctx) => {
    if (def.coerce)
      try {
        payload.value = Number(payload.value);
      } catch (_) {}
    const input = payload.value;
    if (typeof input === "number" && !Number.isNaN(input) && Number.isFinite(input)) {
      return payload;
    }
    const received = typeof input === "number" ? Number.isNaN(input) ? "NaN" : !Number.isFinite(input) ? "Infinity" : undefined : undefined;
    payload.issues.push({
      expected: "number",
      code: "invalid_type",
      input,
      inst,
      ...received ? { received } : {}
    });
    return payload;
  };
});
var $ZodNumberFormat = /* @__PURE__ */ $constructor("$ZodNumberFormat", (inst, def) => {
  $ZodCheckNumberFormat.init(inst, def);
  $ZodNumber.init(inst, def);
});
var $ZodBoolean = /* @__PURE__ */ $constructor("$ZodBoolean", (inst, def) => {
  $ZodType.init(inst, def);
  inst._zod.pattern = boolean;
  inst._zod.parse = (payload, _ctx) => {
    if (def.coerce)
      try {
        payload.value = Boolean(payload.value);
      } catch (_) {}
    const input = payload.value;
    if (typeof input === "boolean")
      return payload;
    payload.issues.push({
      expected: "boolean",
      code: "invalid_type",
      input,
      inst
    });
    return payload;
  };
});
var $ZodUnknown = /* @__PURE__ */ $constructor("$ZodUnknown", (inst, def) => {
  $ZodType.init(inst, def);
  inst._zod.parse = (payload) => payload;
});
var $ZodNever = /* @__PURE__ */ $constructor("$ZodNever", (inst, def) => {
  $ZodType.init(inst, def);
  inst._zod.parse = (payload, _ctx) => {
    payload.issues.push({
      expected: "never",
      code: "invalid_type",
      input: payload.value,
      inst
    });
    return payload;
  };
});
function handleArrayResult(result, final, index) {
  if (result.issues.length) {
    final.issues.push(...prefixIssues(index, result.issues));
  }
  final.value[index] = result.value;
}
var $ZodArray = /* @__PURE__ */ $constructor("$ZodArray", (inst, def) => {
  $ZodType.init(inst, def);
  inst._zod.parse = (payload, ctx) => {
    const input = payload.value;
    if (!Array.isArray(input)) {
      payload.issues.push({
        expected: "array",
        code: "invalid_type",
        input,
        inst
      });
      return payload;
    }
    payload.value = Array(input.length);
    const proms = [];
    for (let i = 0;i < input.length; i++) {
      const item = input[i];
      const result = def.element._zod.run({
        value: item,
        issues: []
      }, ctx);
      if (result instanceof Promise) {
        proms.push(result.then((result) => handleArrayResult(result, payload, i)));
      } else {
        handleArrayResult(result, payload, i);
      }
    }
    if (proms.length) {
      return Promise.all(proms).then(() => payload);
    }
    return payload;
  };
});
function handlePropertyResult(result, final, key, input, isOptionalIn, isOptionalOut) {
  const isPresent = key in input;
  if (result.issues.length) {
    if (isOptionalIn && isOptionalOut && !isPresent) {
      return;
    }
    final.issues.push(...prefixIssues(key, result.issues));
  }
  if (!isPresent && !isOptionalIn) {
    if (!result.issues.length) {
      final.issues.push({
        code: "invalid_type",
        expected: "nonoptional",
        input: undefined,
        path: [key]
      });
    }
    return;
  }
  if (result.value === undefined) {
    if (isPresent) {
      final.value[key] = undefined;
    }
  } else {
    final.value[key] = result.value;
  }
}
function normalizeDef(def) {
  const keys = Object.keys(def.shape);
  for (const k of keys) {
    if (!def.shape?.[k]?._zod?.traits?.has("$ZodType")) {
      throw new Error(`Invalid element at key "${k}": expected a Zod schema`);
    }
  }
  const okeys = optionalKeys(def.shape);
  return {
    ...def,
    keys,
    keySet: new Set(keys),
    numKeys: keys.length,
    optionalKeys: new Set(okeys)
  };
}
function handleCatchall(proms, input, payload, ctx, def, inst) {
  const unrecognized = [];
  const keySet = def.keySet;
  const _catchall = def.catchall._zod;
  const t = _catchall.def.type;
  const isOptionalIn = _catchall.optin === "optional";
  const isOptionalOut = _catchall.optout === "optional";
  for (const key in input) {
    if (key === "__proto__")
      continue;
    if (keySet.has(key))
      continue;
    if (t === "never") {
      unrecognized.push(key);
      continue;
    }
    const r = _catchall.run({ value: input[key], issues: [] }, ctx);
    if (r instanceof Promise) {
      proms.push(r.then((r) => handlePropertyResult(r, payload, key, input, isOptionalIn, isOptionalOut)));
    } else {
      handlePropertyResult(r, payload, key, input, isOptionalIn, isOptionalOut);
    }
  }
  if (unrecognized.length) {
    payload.issues.push({
      code: "unrecognized_keys",
      keys: unrecognized,
      input,
      inst
    });
  }
  if (!proms.length)
    return payload;
  return Promise.all(proms).then(() => {
    return payload;
  });
}
var $ZodObject = /* @__PURE__ */ $constructor("$ZodObject", (inst, def) => {
  $ZodType.init(inst, def);
  const desc = Object.getOwnPropertyDescriptor(def, "shape");
  if (!desc?.get) {
    const sh = def.shape;
    Object.defineProperty(def, "shape", {
      get: () => {
        const newSh = { ...sh };
        Object.defineProperty(def, "shape", {
          value: newSh
        });
        return newSh;
      }
    });
  }
  const _normalized = cached(() => normalizeDef(def));
  defineLazy(inst._zod, "propValues", () => {
    const shape = def.shape;
    const propValues = {};
    for (const key in shape) {
      const field = shape[key]._zod;
      if (field.values) {
        propValues[key] ?? (propValues[key] = new Set);
        for (const v of field.values)
          propValues[key].add(v);
      }
    }
    return propValues;
  });
  const isObject2 = isObject;
  const catchall = def.catchall;
  let value;
  inst._zod.parse = (payload, ctx) => {
    value ?? (value = _normalized.value);
    const input = payload.value;
    if (!isObject2(input)) {
      payload.issues.push({
        expected: "object",
        code: "invalid_type",
        input,
        inst
      });
      return payload;
    }
    payload.value = {};
    const proms = [];
    const shape = value.shape;
    for (const key of value.keys) {
      const el = shape[key];
      const isOptionalIn = el._zod.optin === "optional";
      const isOptionalOut = el._zod.optout === "optional";
      const r = el._zod.run({ value: input[key], issues: [] }, ctx);
      if (r instanceof Promise) {
        proms.push(r.then((r) => handlePropertyResult(r, payload, key, input, isOptionalIn, isOptionalOut)));
      } else {
        handlePropertyResult(r, payload, key, input, isOptionalIn, isOptionalOut);
      }
    }
    if (!catchall) {
      return proms.length ? Promise.all(proms).then(() => payload) : payload;
    }
    return handleCatchall(proms, input, payload, ctx, _normalized.value, inst);
  };
});
var $ZodObjectJIT = /* @__PURE__ */ $constructor("$ZodObjectJIT", (inst, def) => {
  $ZodObject.init(inst, def);
  const superParse = inst._zod.parse;
  const _normalized = cached(() => normalizeDef(def));
  const generateFastpass = (shape) => {
    const doc = new Doc(["shape", "payload", "ctx"]);
    const normalized = _normalized.value;
    const parseStr = (key) => {
      const k = esc(key);
      return `shape[${k}]._zod.run({ value: input[${k}], issues: [] }, ctx)`;
    };
    doc.write(`const input = payload.value;`);
    const ids = Object.create(null);
    let counter = 0;
    for (const key of normalized.keys) {
      ids[key] = `key_${counter++}`;
    }
    doc.write(`const newResult = {};`);
    for (const key of normalized.keys) {
      const id = ids[key];
      const k = esc(key);
      const schema = shape[key];
      const isOptionalIn = schema?._zod?.optin === "optional";
      const isOptionalOut = schema?._zod?.optout === "optional";
      doc.write(`const ${id} = ${parseStr(key)};`);
      if (isOptionalIn && isOptionalOut) {
        doc.write(`
        if (${id}.issues.length) {
          if (${k} in input) {
            payload.issues = payload.issues.concat(${id}.issues.map(iss => ({
              ...iss,
              path: iss.path ? [${k}, ...iss.path] : [${k}]
            })));
          }
        }
        
        if (${id}.value === undefined) {
          if (${k} in input) {
            newResult[${k}] = undefined;
          }
        } else {
          newResult[${k}] = ${id}.value;
        }
        
      `);
      } else if (!isOptionalIn) {
        doc.write(`
        const ${id}_present = ${k} in input;
        if (${id}.issues.length) {
          payload.issues = payload.issues.concat(${id}.issues.map(iss => ({
            ...iss,
            path: iss.path ? [${k}, ...iss.path] : [${k}]
          })));
        }
        if (!${id}_present && !${id}.issues.length) {
          payload.issues.push({
            code: "invalid_type",
            expected: "nonoptional",
            input: undefined,
            path: [${k}]
          });
        }

        if (${id}_present) {
          if (${id}.value === undefined) {
            newResult[${k}] = undefined;
          } else {
            newResult[${k}] = ${id}.value;
          }
        }

      `);
      } else {
        doc.write(`
        if (${id}.issues.length) {
          payload.issues = payload.issues.concat(${id}.issues.map(iss => ({
            ...iss,
            path: iss.path ? [${k}, ...iss.path] : [${k}]
          })));
        }
        
        if (${id}.value === undefined) {
          if (${k} in input) {
            newResult[${k}] = undefined;
          }
        } else {
          newResult[${k}] = ${id}.value;
        }
        
      `);
      }
    }
    doc.write(`payload.value = newResult;`);
    doc.write(`return payload;`);
    const fn = doc.compile();
    return (payload, ctx) => fn(shape, payload, ctx);
  };
  let fastpass;
  const isObject2 = isObject;
  const jit = !globalConfig.jitless;
  const allowsEval2 = allowsEval;
  const fastEnabled = jit && allowsEval2.value;
  const catchall = def.catchall;
  let value;
  inst._zod.parse = (payload, ctx) => {
    value ?? (value = _normalized.value);
    const input = payload.value;
    if (!isObject2(input)) {
      payload.issues.push({
        expected: "object",
        code: "invalid_type",
        input,
        inst
      });
      return payload;
    }
    if (jit && fastEnabled && ctx?.async === false && ctx.jitless !== true) {
      if (!fastpass)
        fastpass = generateFastpass(def.shape);
      payload = fastpass(payload, ctx);
      if (!catchall)
        return payload;
      return handleCatchall([], input, payload, ctx, value, inst);
    }
    return superParse(payload, ctx);
  };
});
function handleUnionResults(results, final, inst, ctx) {
  for (const result of results) {
    if (result.issues.length === 0) {
      final.value = result.value;
      return final;
    }
  }
  const nonaborted = results.filter((r) => !aborted(r));
  if (nonaborted.length === 1) {
    final.value = nonaborted[0].value;
    return nonaborted[0];
  }
  final.issues.push({
    code: "invalid_union",
    input: final.value,
    inst,
    errors: results.map((result) => result.issues.map((iss) => finalizeIssue(iss, ctx, config())))
  });
  return final;
}
var $ZodUnion = /* @__PURE__ */ $constructor("$ZodUnion", (inst, def) => {
  $ZodType.init(inst, def);
  defineLazy(inst._zod, "optin", () => def.options.some((o) => o._zod.optin === "optional") ? "optional" : undefined);
  defineLazy(inst._zod, "optout", () => def.options.some((o) => o._zod.optout === "optional") ? "optional" : undefined);
  defineLazy(inst._zod, "values", () => {
    if (def.options.every((o) => o._zod.values)) {
      return new Set(def.options.flatMap((option) => Array.from(option._zod.values)));
    }
    return;
  });
  defineLazy(inst._zod, "pattern", () => {
    if (def.options.every((o) => o._zod.pattern)) {
      const patterns = def.options.map((o) => o._zod.pattern);
      return new RegExp(`^(${patterns.map((p) => cleanRegex(p.source)).join("|")})$`);
    }
    return;
  });
  const first = def.options.length === 1 ? def.options[0]._zod.run : null;
  inst._zod.parse = (payload, ctx) => {
    if (first) {
      return first(payload, ctx);
    }
    let async = false;
    const results = [];
    for (const option of def.options) {
      const result = option._zod.run({
        value: payload.value,
        issues: []
      }, ctx);
      if (result instanceof Promise) {
        results.push(result);
        async = true;
      } else {
        if (result.issues.length === 0)
          return result;
        results.push(result);
      }
    }
    if (!async)
      return handleUnionResults(results, payload, inst, ctx);
    return Promise.all(results).then((results) => {
      return handleUnionResults(results, payload, inst, ctx);
    });
  };
});
var $ZodIntersection = /* @__PURE__ */ $constructor("$ZodIntersection", (inst, def) => {
  $ZodType.init(inst, def);
  inst._zod.parse = (payload, ctx) => {
    const input = payload.value;
    const left = def.left._zod.run({ value: input, issues: [] }, ctx);
    const right = def.right._zod.run({ value: input, issues: [] }, ctx);
    const async = left instanceof Promise || right instanceof Promise;
    if (async) {
      return Promise.all([left, right]).then(([left, right]) => {
        return handleIntersectionResults(payload, left, right);
      });
    }
    return handleIntersectionResults(payload, left, right);
  };
});
function mergeValues(a, b) {
  if (a === b) {
    return { valid: true, data: a };
  }
  if (a instanceof Date && b instanceof Date && +a === +b) {
    return { valid: true, data: a };
  }
  if (isPlainObject(a) && isPlainObject(b)) {
    const bKeys = Object.keys(b);
    const sharedKeys = Object.keys(a).filter((key) => bKeys.indexOf(key) !== -1);
    const newObj = { ...a, ...b };
    for (const key of sharedKeys) {
      const sharedValue = mergeValues(a[key], b[key]);
      if (!sharedValue.valid) {
        return {
          valid: false,
          mergeErrorPath: [key, ...sharedValue.mergeErrorPath]
        };
      }
      newObj[key] = sharedValue.data;
    }
    return { valid: true, data: newObj };
  }
  if (Array.isArray(a) && Array.isArray(b)) {
    if (a.length !== b.length) {
      return { valid: false, mergeErrorPath: [] };
    }
    const newArray = [];
    for (let index = 0;index < a.length; index++) {
      const itemA = a[index];
      const itemB = b[index];
      const sharedValue = mergeValues(itemA, itemB);
      if (!sharedValue.valid) {
        return {
          valid: false,
          mergeErrorPath: [index, ...sharedValue.mergeErrorPath]
        };
      }
      newArray.push(sharedValue.data);
    }
    return { valid: true, data: newArray };
  }
  return { valid: false, mergeErrorPath: [] };
}
function handleIntersectionResults(result, left, right) {
  const unrecKeys = new Map;
  let unrecIssue;
  for (const iss of left.issues) {
    if (iss.code === "unrecognized_keys") {
      unrecIssue ?? (unrecIssue = iss);
      for (const k of iss.keys) {
        if (!unrecKeys.has(k))
          unrecKeys.set(k, {});
        unrecKeys.get(k).l = true;
      }
    } else {
      result.issues.push(iss);
    }
  }
  for (const iss of right.issues) {
    if (iss.code === "unrecognized_keys") {
      for (const k of iss.keys) {
        if (!unrecKeys.has(k))
          unrecKeys.set(k, {});
        unrecKeys.get(k).r = true;
      }
    } else {
      result.issues.push(iss);
    }
  }
  const bothKeys = [...unrecKeys].filter(([, f]) => f.l && f.r).map(([k]) => k);
  if (bothKeys.length && unrecIssue) {
    result.issues.push({ ...unrecIssue, keys: bothKeys });
  }
  if (aborted(result))
    return result;
  const merged = mergeValues(left.value, right.value);
  if (!merged.valid) {
    throw new Error(`Unmergable intersection. Error path: ` + `${JSON.stringify(merged.mergeErrorPath)}`);
  }
  result.value = merged.data;
  return result;
}
var $ZodRecord = /* @__PURE__ */ $constructor("$ZodRecord", (inst, def) => {
  $ZodType.init(inst, def);
  inst._zod.parse = (payload, ctx) => {
    const input = payload.value;
    if (!isPlainObject(input)) {
      payload.issues.push({
        expected: "record",
        code: "invalid_type",
        input,
        inst
      });
      return payload;
    }
    const proms = [];
    const values = def.keyType._zod.values;
    if (values) {
      payload.value = {};
      const recordKeys = new Set;
      for (const key of values) {
        if (typeof key === "string" || typeof key === "number" || typeof key === "symbol") {
          recordKeys.add(typeof key === "number" ? key.toString() : key);
          const keyResult = def.keyType._zod.run({ value: key, issues: [] }, ctx);
          if (keyResult instanceof Promise) {
            throw new Error("Async schemas not supported in object keys currently");
          }
          if (keyResult.issues.length) {
            payload.issues.push({
              code: "invalid_key",
              origin: "record",
              issues: keyResult.issues.map((iss) => finalizeIssue(iss, ctx, config())),
              input: key,
              path: [key],
              inst
            });
            continue;
          }
          const outKey = keyResult.value;
          const result = def.valueType._zod.run({ value: input[key], issues: [] }, ctx);
          if (result instanceof Promise) {
            proms.push(result.then((result) => {
              if (result.issues.length) {
                payload.issues.push(...prefixIssues(key, result.issues));
              }
              payload.value[outKey] = result.value;
            }));
          } else {
            if (result.issues.length) {
              payload.issues.push(...prefixIssues(key, result.issues));
            }
            payload.value[outKey] = result.value;
          }
        }
      }
      let unrecognized;
      for (const key in input) {
        if (!recordKeys.has(key)) {
          unrecognized = unrecognized ?? [];
          unrecognized.push(key);
        }
      }
      if (unrecognized && unrecognized.length > 0) {
        payload.issues.push({
          code: "unrecognized_keys",
          input,
          inst,
          keys: unrecognized
        });
      }
    } else {
      payload.value = {};
      for (const key of Reflect.ownKeys(input)) {
        if (key === "__proto__")
          continue;
        if (!Object.prototype.propertyIsEnumerable.call(input, key))
          continue;
        let keyResult = def.keyType._zod.run({ value: key, issues: [] }, ctx);
        if (keyResult instanceof Promise) {
          throw new Error("Async schemas not supported in object keys currently");
        }
        const checkNumericKey = typeof key === "string" && number.test(key) && keyResult.issues.length;
        if (checkNumericKey) {
          const retryResult = def.keyType._zod.run({ value: Number(key), issues: [] }, ctx);
          if (retryResult instanceof Promise) {
            throw new Error("Async schemas not supported in object keys currently");
          }
          if (retryResult.issues.length === 0) {
            keyResult = retryResult;
          }
        }
        if (keyResult.issues.length) {
          if (def.mode === "loose") {
            payload.value[key] = input[key];
          } else {
            payload.issues.push({
              code: "invalid_key",
              origin: "record",
              issues: keyResult.issues.map((iss) => finalizeIssue(iss, ctx, config())),
              input: key,
              path: [key],
              inst
            });
          }
          continue;
        }
        const result = def.valueType._zod.run({ value: input[key], issues: [] }, ctx);
        if (result instanceof Promise) {
          proms.push(result.then((result) => {
            if (result.issues.length) {
              payload.issues.push(...prefixIssues(key, result.issues));
            }
            payload.value[keyResult.value] = result.value;
          }));
        } else {
          if (result.issues.length) {
            payload.issues.push(...prefixIssues(key, result.issues));
          }
          payload.value[keyResult.value] = result.value;
        }
      }
    }
    if (proms.length) {
      return Promise.all(proms).then(() => payload);
    }
    return payload;
  };
});
var $ZodEnum = /* @__PURE__ */ $constructor("$ZodEnum", (inst, def) => {
  $ZodType.init(inst, def);
  const values = getEnumValues(def.entries);
  const valuesSet = new Set(values);
  inst._zod.values = valuesSet;
  inst._zod.pattern = new RegExp(`^(${values.filter((k) => propertyKeyTypes.has(typeof k)).map((o) => typeof o === "string" ? escapeRegex(o) : o.toString()).join("|")})$`);
  inst._zod.parse = (payload, _ctx) => {
    const input = payload.value;
    if (valuesSet.has(input)) {
      return payload;
    }
    payload.issues.push({
      code: "invalid_value",
      values,
      input,
      inst
    });
    return payload;
  };
});
var $ZodLiteral = /* @__PURE__ */ $constructor("$ZodLiteral", (inst, def) => {
  $ZodType.init(inst, def);
  if (def.values.length === 0) {
    throw new Error("Cannot create literal schema with no valid values");
  }
  const values = new Set(def.values);
  inst._zod.values = values;
  inst._zod.pattern = new RegExp(`^(${def.values.map((o) => typeof o === "string" ? escapeRegex(o) : o ? escapeRegex(o.toString()) : String(o)).join("|")})$`);
  inst._zod.parse = (payload, _ctx) => {
    const input = payload.value;
    if (values.has(input)) {
      return payload;
    }
    payload.issues.push({
      code: "invalid_value",
      values: def.values,
      input,
      inst
    });
    return payload;
  };
});
var $ZodTransform = /* @__PURE__ */ $constructor("$ZodTransform", (inst, def) => {
  $ZodType.init(inst, def);
  inst._zod.optin = "optional";
  inst._zod.parse = (payload, ctx) => {
    if (ctx.direction === "backward") {
      throw new $ZodEncodeError(inst.constructor.name);
    }
    const _out = def.transform(payload.value, payload);
    if (ctx.async) {
      const output = _out instanceof Promise ? _out : Promise.resolve(_out);
      return output.then((output) => {
        payload.value = output;
        payload.fallback = true;
        return payload;
      });
    }
    if (_out instanceof Promise) {
      throw new $ZodAsyncError;
    }
    payload.value = _out;
    payload.fallback = true;
    return payload;
  };
});
function handleOptionalResult(result, input) {
  if (input === undefined && (result.issues.length || result.fallback)) {
    return { issues: [], value: undefined };
  }
  return result;
}
var $ZodOptional = /* @__PURE__ */ $constructor("$ZodOptional", (inst, def) => {
  $ZodType.init(inst, def);
  inst._zod.optin = "optional";
  inst._zod.optout = "optional";
  defineLazy(inst._zod, "values", () => {
    return def.innerType._zod.values ? new Set([...def.innerType._zod.values, undefined]) : undefined;
  });
  defineLazy(inst._zod, "pattern", () => {
    const pattern = def.innerType._zod.pattern;
    return pattern ? new RegExp(`^(${cleanRegex(pattern.source)})?$`) : undefined;
  });
  inst._zod.parse = (payload, ctx) => {
    if (def.innerType._zod.optin === "optional") {
      const input = payload.value;
      const result = def.innerType._zod.run(payload, ctx);
      if (result instanceof Promise)
        return result.then((r) => handleOptionalResult(r, input));
      return handleOptionalResult(result, input);
    }
    if (payload.value === undefined) {
      return payload;
    }
    return def.innerType._zod.run(payload, ctx);
  };
});
var $ZodExactOptional = /* @__PURE__ */ $constructor("$ZodExactOptional", (inst, def) => {
  $ZodOptional.init(inst, def);
  defineLazy(inst._zod, "values", () => def.innerType._zod.values);
  defineLazy(inst._zod, "pattern", () => def.innerType._zod.pattern);
  inst._zod.parse = (payload, ctx) => {
    return def.innerType._zod.run(payload, ctx);
  };
});
var $ZodNullable = /* @__PURE__ */ $constructor("$ZodNullable", (inst, def) => {
  $ZodType.init(inst, def);
  defineLazy(inst._zod, "optin", () => def.innerType._zod.optin);
  defineLazy(inst._zod, "optout", () => def.innerType._zod.optout);
  defineLazy(inst._zod, "pattern", () => {
    const pattern = def.innerType._zod.pattern;
    return pattern ? new RegExp(`^(${cleanRegex(pattern.source)}|null)$`) : undefined;
  });
  defineLazy(inst._zod, "values", () => {
    return def.innerType._zod.values ? new Set([...def.innerType._zod.values, null]) : undefined;
  });
  inst._zod.parse = (payload, ctx) => {
    if (payload.value === null)
      return payload;
    return def.innerType._zod.run(payload, ctx);
  };
});
var $ZodDefault = /* @__PURE__ */ $constructor("$ZodDefault", (inst, def) => {
  $ZodType.init(inst, def);
  inst._zod.optin = "optional";
  defineLazy(inst._zod, "values", () => def.innerType._zod.values);
  inst._zod.parse = (payload, ctx) => {
    if (ctx.direction === "backward") {
      return def.innerType._zod.run(payload, ctx);
    }
    if (payload.value === undefined) {
      payload.value = def.defaultValue;
      return payload;
    }
    const result = def.innerType._zod.run(payload, ctx);
    if (result instanceof Promise) {
      return result.then((result) => handleDefaultResult(result, def));
    }
    return handleDefaultResult(result, def);
  };
});
function handleDefaultResult(payload, def) {
  if (payload.value === undefined) {
    payload.value = def.defaultValue;
  }
  return payload;
}
var $ZodPrefault = /* @__PURE__ */ $constructor("$ZodPrefault", (inst, def) => {
  $ZodType.init(inst, def);
  inst._zod.optin = "optional";
  defineLazy(inst._zod, "values", () => def.innerType._zod.values);
  inst._zod.parse = (payload, ctx) => {
    if (ctx.direction === "backward") {
      return def.innerType._zod.run(payload, ctx);
    }
    if (payload.value === undefined) {
      payload.value = def.defaultValue;
    }
    return def.innerType._zod.run(payload, ctx);
  };
});
var $ZodNonOptional = /* @__PURE__ */ $constructor("$ZodNonOptional", (inst, def) => {
  $ZodType.init(inst, def);
  defineLazy(inst._zod, "values", () => {
    const v = def.innerType._zod.values;
    return v ? new Set([...v].filter((x) => x !== undefined)) : undefined;
  });
  inst._zod.parse = (payload, ctx) => {
    const result = def.innerType._zod.run(payload, ctx);
    if (result instanceof Promise) {
      return result.then((result) => handleNonOptionalResult(result, inst));
    }
    return handleNonOptionalResult(result, inst);
  };
});
function handleNonOptionalResult(payload, inst) {
  if (!payload.issues.length && payload.value === undefined) {
    payload.issues.push({
      code: "invalid_type",
      expected: "nonoptional",
      input: payload.value,
      inst
    });
  }
  return payload;
}
var $ZodCatch = /* @__PURE__ */ $constructor("$ZodCatch", (inst, def) => {
  $ZodType.init(inst, def);
  inst._zod.optin = "optional";
  defineLazy(inst._zod, "optout", () => def.innerType._zod.optout);
  defineLazy(inst._zod, "values", () => def.innerType._zod.values);
  inst._zod.parse = (payload, ctx) => {
    if (ctx.direction === "backward") {
      return def.innerType._zod.run(payload, ctx);
    }
    const result = def.innerType._zod.run(payload, ctx);
    if (result instanceof Promise) {
      return result.then((result) => {
        payload.value = result.value;
        if (result.issues.length) {
          payload.value = def.catchValue({
            ...payload,
            error: {
              issues: result.issues.map((iss) => finalizeIssue(iss, ctx, config()))
            },
            input: payload.value
          });
          payload.issues = [];
          payload.fallback = true;
        }
        return payload;
      });
    }
    payload.value = result.value;
    if (result.issues.length) {
      payload.value = def.catchValue({
        ...payload,
        error: {
          issues: result.issues.map((iss) => finalizeIssue(iss, ctx, config()))
        },
        input: payload.value
      });
      payload.issues = [];
      payload.fallback = true;
    }
    return payload;
  };
});
var $ZodPipe = /* @__PURE__ */ $constructor("$ZodPipe", (inst, def) => {
  $ZodType.init(inst, def);
  defineLazy(inst._zod, "values", () => def.in._zod.values);
  defineLazy(inst._zod, "optin", () => def.in._zod.optin);
  defineLazy(inst._zod, "optout", () => def.out._zod.optout);
  defineLazy(inst._zod, "propValues", () => def.in._zod.propValues);
  inst._zod.parse = (payload, ctx) => {
    if (ctx.direction === "backward") {
      const right = def.out._zod.run(payload, ctx);
      if (right instanceof Promise) {
        return right.then((right) => handlePipeResult(right, def.in, ctx));
      }
      return handlePipeResult(right, def.in, ctx);
    }
    const left = def.in._zod.run(payload, ctx);
    if (left instanceof Promise) {
      return left.then((left) => handlePipeResult(left, def.out, ctx));
    }
    return handlePipeResult(left, def.out, ctx);
  };
});
function handlePipeResult(left, next, ctx) {
  if (left.issues.length) {
    left.aborted = true;
    return left;
  }
  return next._zod.run({ value: left.value, issues: left.issues, fallback: left.fallback }, ctx);
}
var $ZodReadonly = /* @__PURE__ */ $constructor("$ZodReadonly", (inst, def) => {
  $ZodType.init(inst, def);
  defineLazy(inst._zod, "propValues", () => def.innerType._zod.propValues);
  defineLazy(inst._zod, "values", () => def.innerType._zod.values);
  defineLazy(inst._zod, "optin", () => def.innerType?._zod?.optin);
  defineLazy(inst._zod, "optout", () => def.innerType?._zod?.optout);
  inst._zod.parse = (payload, ctx) => {
    if (ctx.direction === "backward") {
      return def.innerType._zod.run(payload, ctx);
    }
    const result = def.innerType._zod.run(payload, ctx);
    if (result instanceof Promise) {
      return result.then(handleReadonlyResult);
    }
    return handleReadonlyResult(result);
  };
});
function handleReadonlyResult(payload) {
  payload.value = Object.freeze(payload.value);
  return payload;
}
var $ZodCustom = /* @__PURE__ */ $constructor("$ZodCustom", (inst, def) => {
  $ZodCheck.init(inst, def);
  $ZodType.init(inst, def);
  inst._zod.parse = (payload, _) => {
    return payload;
  };
  inst._zod.check = (payload) => {
    const input = payload.value;
    const r = def.fn(input);
    if (r instanceof Promise) {
      return r.then((r) => handleRefineResult(r, payload, input, inst));
    }
    handleRefineResult(r, payload, input, inst);
    return;
  };
});
function handleRefineResult(result, payload, input, inst) {
  if (!result) {
    const _iss = {
      code: "custom",
      input,
      inst,
      path: [...inst._zod.def.path ?? []],
      continue: !inst._zod.def.abort
    };
    if (inst._zod.def.params)
      _iss.params = inst._zod.def.params;
    payload.issues.push(issue(_iss));
  }
}
// ../../ts-spaces/uno-multiplayer/node_modules/zod/v4/core/registries.js
var _a2;
var $output = Symbol("ZodOutput");
var $input = Symbol("ZodInput");

class $ZodRegistry {
  constructor() {
    this._map = new WeakMap;
    this._idmap = new Map;
  }
  add(schema, ..._meta) {
    const meta = _meta[0];
    this._map.set(schema, meta);
    if (meta && typeof meta === "object" && "id" in meta) {
      this._idmap.set(meta.id, schema);
    }
    return this;
  }
  clear() {
    this._map = new WeakMap;
    this._idmap = new Map;
    return this;
  }
  remove(schema) {
    const meta = this._map.get(schema);
    if (meta && typeof meta === "object" && "id" in meta) {
      this._idmap.delete(meta.id);
    }
    this._map.delete(schema);
    return this;
  }
  get(schema) {
    const p = schema._zod.parent;
    if (p) {
      const pm = { ...this.get(p) ?? {} };
      delete pm.id;
      const f = { ...pm, ...this._map.get(schema) };
      return Object.keys(f).length ? f : undefined;
    }
    return this._map.get(schema);
  }
  has(schema) {
    return this._map.has(schema);
  }
}
function registry() {
  return new $ZodRegistry;
}
(_a2 = globalThis).__zod_globalRegistry ?? (_a2.__zod_globalRegistry = registry());
var globalRegistry = globalThis.__zod_globalRegistry;
// ../../ts-spaces/uno-multiplayer/node_modules/zod/v4/core/api.js
function _string(Class, params) {
  return new Class({
    type: "string",
    ...normalizeParams(params)
  });
}
function _email(Class, params) {
  return new Class({
    type: "string",
    format: "email",
    check: "string_format",
    abort: false,
    ...normalizeParams(params)
  });
}
function _guid(Class, params) {
  return new Class({
    type: "string",
    format: "guid",
    check: "string_format",
    abort: false,
    ...normalizeParams(params)
  });
}
function _uuid(Class, params) {
  return new Class({
    type: "string",
    format: "uuid",
    check: "string_format",
    abort: false,
    ...normalizeParams(params)
  });
}
function _uuidv4(Class, params) {
  return new Class({
    type: "string",
    format: "uuid",
    check: "string_format",
    abort: false,
    version: "v4",
    ...normalizeParams(params)
  });
}
function _uuidv6(Class, params) {
  return new Class({
    type: "string",
    format: "uuid",
    check: "string_format",
    abort: false,
    version: "v6",
    ...normalizeParams(params)
  });
}
function _uuidv7(Class, params) {
  return new Class({
    type: "string",
    format: "uuid",
    check: "string_format",
    abort: false,
    version: "v7",
    ...normalizeParams(params)
  });
}
function _url(Class, params) {
  return new Class({
    type: "string",
    format: "url",
    check: "string_format",
    abort: false,
    ...normalizeParams(params)
  });
}
function _emoji2(Class, params) {
  return new Class({
    type: "string",
    format: "emoji",
    check: "string_format",
    abort: false,
    ...normalizeParams(params)
  });
}
function _nanoid(Class, params) {
  return new Class({
    type: "string",
    format: "nanoid",
    check: "string_format",
    abort: false,
    ...normalizeParams(params)
  });
}
function _cuid(Class, params) {
  return new Class({
    type: "string",
    format: "cuid",
    check: "string_format",
    abort: false,
    ...normalizeParams(params)
  });
}
function _cuid2(Class, params) {
  return new Class({
    type: "string",
    format: "cuid2",
    check: "string_format",
    abort: false,
    ...normalizeParams(params)
  });
}
function _ulid(Class, params) {
  return new Class({
    type: "string",
    format: "ulid",
    check: "string_format",
    abort: false,
    ...normalizeParams(params)
  });
}
function _xid(Class, params) {
  return new Class({
    type: "string",
    format: "xid",
    check: "string_format",
    abort: false,
    ...normalizeParams(params)
  });
}
function _ksuid(Class, params) {
  return new Class({
    type: "string",
    format: "ksuid",
    check: "string_format",
    abort: false,
    ...normalizeParams(params)
  });
}
function _ipv4(Class, params) {
  return new Class({
    type: "string",
    format: "ipv4",
    check: "string_format",
    abort: false,
    ...normalizeParams(params)
  });
}
function _ipv6(Class, params) {
  return new Class({
    type: "string",
    format: "ipv6",
    check: "string_format",
    abort: false,
    ...normalizeParams(params)
  });
}
function _cidrv4(Class, params) {
  return new Class({
    type: "string",
    format: "cidrv4",
    check: "string_format",
    abort: false,
    ...normalizeParams(params)
  });
}
function _cidrv6(Class, params) {
  return new Class({
    type: "string",
    format: "cidrv6",
    check: "string_format",
    abort: false,
    ...normalizeParams(params)
  });
}
function _base64(Class, params) {
  return new Class({
    type: "string",
    format: "base64",
    check: "string_format",
    abort: false,
    ...normalizeParams(params)
  });
}
function _base64url(Class, params) {
  return new Class({
    type: "string",
    format: "base64url",
    check: "string_format",
    abort: false,
    ...normalizeParams(params)
  });
}
function _e164(Class, params) {
  return new Class({
    type: "string",
    format: "e164",
    check: "string_format",
    abort: false,
    ...normalizeParams(params)
  });
}
function _jwt(Class, params) {
  return new Class({
    type: "string",
    format: "jwt",
    check: "string_format",
    abort: false,
    ...normalizeParams(params)
  });
}
function _isoDateTime(Class, params) {
  return new Class({
    type: "string",
    format: "datetime",
    check: "string_format",
    offset: false,
    local: false,
    precision: null,
    ...normalizeParams(params)
  });
}
function _isoDate(Class, params) {
  return new Class({
    type: "string",
    format: "date",
    check: "string_format",
    ...normalizeParams(params)
  });
}
function _isoTime(Class, params) {
  return new Class({
    type: "string",
    format: "time",
    check: "string_format",
    precision: null,
    ...normalizeParams(params)
  });
}
function _isoDuration(Class, params) {
  return new Class({
    type: "string",
    format: "duration",
    check: "string_format",
    ...normalizeParams(params)
  });
}
function _number(Class, params) {
  return new Class({
    type: "number",
    checks: [],
    ...normalizeParams(params)
  });
}
function _int(Class, params) {
  return new Class({
    type: "number",
    check: "number_format",
    abort: false,
    format: "safeint",
    ...normalizeParams(params)
  });
}
function _boolean(Class, params) {
  return new Class({
    type: "boolean",
    ...normalizeParams(params)
  });
}
function _unknown(Class) {
  return new Class({
    type: "unknown"
  });
}
function _never(Class, params) {
  return new Class({
    type: "never",
    ...normalizeParams(params)
  });
}
function _lt(value, params) {
  return new $ZodCheckLessThan({
    check: "less_than",
    ...normalizeParams(params),
    value,
    inclusive: false
  });
}
function _lte(value, params) {
  return new $ZodCheckLessThan({
    check: "less_than",
    ...normalizeParams(params),
    value,
    inclusive: true
  });
}
function _gt(value, params) {
  return new $ZodCheckGreaterThan({
    check: "greater_than",
    ...normalizeParams(params),
    value,
    inclusive: false
  });
}
function _gte(value, params) {
  return new $ZodCheckGreaterThan({
    check: "greater_than",
    ...normalizeParams(params),
    value,
    inclusive: true
  });
}
function _multipleOf(value, params) {
  return new $ZodCheckMultipleOf({
    check: "multiple_of",
    ...normalizeParams(params),
    value
  });
}
function _maxLength(maximum, params) {
  const ch = new $ZodCheckMaxLength({
    check: "max_length",
    ...normalizeParams(params),
    maximum
  });
  return ch;
}
function _minLength(minimum, params) {
  return new $ZodCheckMinLength({
    check: "min_length",
    ...normalizeParams(params),
    minimum
  });
}
function _length(length, params) {
  return new $ZodCheckLengthEquals({
    check: "length_equals",
    ...normalizeParams(params),
    length
  });
}
function _regex(pattern, params) {
  return new $ZodCheckRegex({
    check: "string_format",
    format: "regex",
    ...normalizeParams(params),
    pattern
  });
}
function _lowercase(params) {
  return new $ZodCheckLowerCase({
    check: "string_format",
    format: "lowercase",
    ...normalizeParams(params)
  });
}
function _uppercase(params) {
  return new $ZodCheckUpperCase({
    check: "string_format",
    format: "uppercase",
    ...normalizeParams(params)
  });
}
function _includes(includes, params) {
  return new $ZodCheckIncludes({
    check: "string_format",
    format: "includes",
    ...normalizeParams(params),
    includes
  });
}
function _startsWith(prefix, params) {
  return new $ZodCheckStartsWith({
    check: "string_format",
    format: "starts_with",
    ...normalizeParams(params),
    prefix
  });
}
function _endsWith(suffix, params) {
  return new $ZodCheckEndsWith({
    check: "string_format",
    format: "ends_with",
    ...normalizeParams(params),
    suffix
  });
}
function _overwrite(tx) {
  return new $ZodCheckOverwrite({
    check: "overwrite",
    tx
  });
}
function _normalize(form) {
  return _overwrite((input) => input.normalize(form));
}
function _trim() {
  return _overwrite((input) => input.trim());
}
function _toLowerCase() {
  return _overwrite((input) => input.toLowerCase());
}
function _toUpperCase() {
  return _overwrite((input) => input.toUpperCase());
}
function _slugify() {
  return _overwrite((input) => slugify(input));
}
function _array(Class, element, params) {
  return new Class({
    type: "array",
    element,
    ...normalizeParams(params)
  });
}
function _refine(Class, fn, _params) {
  const schema = new Class({
    type: "custom",
    check: "custom",
    fn,
    ...normalizeParams(_params)
  });
  return schema;
}
function _superRefine(fn, params) {
  const ch = _check((payload) => {
    payload.addIssue = (issue2) => {
      if (typeof issue2 === "string") {
        payload.issues.push(issue(issue2, payload.value, ch._zod.def));
      } else {
        const _issue = issue2;
        if (_issue.fatal)
          _issue.continue = false;
        _issue.code ?? (_issue.code = "custom");
        _issue.input ?? (_issue.input = payload.value);
        _issue.inst ?? (_issue.inst = ch);
        _issue.continue ?? (_issue.continue = !ch._zod.def.abort);
        payload.issues.push(issue(_issue));
      }
    };
    return fn(payload.value, payload);
  }, params);
  return ch;
}
function _check(fn, params) {
  const ch = new $ZodCheck({
    check: "custom",
    ...normalizeParams(params)
  });
  ch._zod.check = fn;
  return ch;
}
// ../../ts-spaces/uno-multiplayer/node_modules/zod/v4/core/to-json-schema.js
function initializeContext(params) {
  let target = params?.target ?? "draft-2020-12";
  if (target === "draft-4")
    target = "draft-04";
  if (target === "draft-7")
    target = "draft-07";
  return {
    processors: params.processors ?? {},
    metadataRegistry: params?.metadata ?? globalRegistry,
    target,
    unrepresentable: params?.unrepresentable ?? "throw",
    override: params?.override ?? (() => {}),
    io: params?.io ?? "output",
    counter: 0,
    seen: new Map,
    cycles: params?.cycles ?? "ref",
    reused: params?.reused ?? "inline",
    external: params?.external ?? undefined
  };
}
function process2(schema, ctx, _params = { path: [], schemaPath: [] }) {
  var _a;
  const def = schema._zod.def;
  const seen = ctx.seen.get(schema);
  if (seen) {
    seen.count++;
    const isCycle = _params.schemaPath.includes(schema);
    if (isCycle) {
      seen.cycle = _params.path;
    }
    return seen.schema;
  }
  const result = { schema: {}, count: 1, cycle: undefined, path: _params.path };
  ctx.seen.set(schema, result);
  const overrideSchema = schema._zod.toJSONSchema?.();
  if (overrideSchema) {
    result.schema = overrideSchema;
  } else {
    const params = {
      ..._params,
      schemaPath: [..._params.schemaPath, schema],
      path: _params.path
    };
    if (schema._zod.processJSONSchema) {
      schema._zod.processJSONSchema(ctx, result.schema, params);
    } else {
      const _json = result.schema;
      const processor = ctx.processors[def.type];
      if (!processor) {
        throw new Error(`[toJSONSchema]: Non-representable type encountered: ${def.type}`);
      }
      processor(schema, ctx, _json, params);
    }
    const parent = schema._zod.parent;
    if (parent) {
      if (!result.ref)
        result.ref = parent;
      process2(parent, ctx, params);
      ctx.seen.get(parent).isParent = true;
    }
  }
  const meta = ctx.metadataRegistry.get(schema);
  if (meta)
    Object.assign(result.schema, meta);
  if (ctx.io === "input" && isTransforming(schema)) {
    delete result.schema.examples;
    delete result.schema.default;
  }
  if (ctx.io === "input" && "_prefault" in result.schema)
    (_a = result.schema).default ?? (_a.default = result.schema._prefault);
  delete result.schema._prefault;
  const _result = ctx.seen.get(schema);
  return _result.schema;
}
function extractDefs(ctx, schema) {
  const root = ctx.seen.get(schema);
  if (!root)
    throw new Error("Unprocessed schema. This is a bug in Zod.");
  const idToSchema = new Map;
  for (const entry of ctx.seen.entries()) {
    const id = ctx.metadataRegistry.get(entry[0])?.id;
    if (id) {
      const existing = idToSchema.get(id);
      if (existing && existing !== entry[0]) {
        throw new Error(`Duplicate schema id "${id}" detected during JSON Schema conversion. Two different schemas cannot share the same id when converted together.`);
      }
      idToSchema.set(id, entry[0]);
    }
  }
  const makeURI = (entry) => {
    const defsSegment = ctx.target === "draft-2020-12" ? "$defs" : "definitions";
    if (ctx.external) {
      const externalId = ctx.external.registry.get(entry[0])?.id;
      const uriGenerator = ctx.external.uri ?? ((id) => id);
      if (externalId) {
        return { ref: uriGenerator(externalId) };
      }
      const id = entry[1].defId ?? entry[1].schema.id ?? `schema${ctx.counter++}`;
      entry[1].defId = id;
      return { defId: id, ref: `${uriGenerator("__shared")}#/${defsSegment}/${id}` };
    }
    if (entry[1] === root) {
      return { ref: "#" };
    }
    const uriPrefix = `#`;
    const defUriPrefix = `${uriPrefix}/${defsSegment}/`;
    const defId = entry[1].schema.id ?? `__schema${ctx.counter++}`;
    return { defId, ref: defUriPrefix + defId };
  };
  const extractToDef = (entry) => {
    if (entry[1].schema.$ref) {
      return;
    }
    const seen = entry[1];
    const { ref, defId } = makeURI(entry);
    seen.def = { ...seen.schema };
    if (defId)
      seen.defId = defId;
    const schema = seen.schema;
    for (const key in schema) {
      delete schema[key];
    }
    schema.$ref = ref;
  };
  if (ctx.cycles === "throw") {
    for (const entry of ctx.seen.entries()) {
      const seen = entry[1];
      if (seen.cycle) {
        throw new Error("Cycle detected: " + `#/${seen.cycle?.join("/")}/<root>` + '\n\nSet the `cycles` parameter to `"ref"` to resolve cyclical schemas with defs.');
      }
    }
  }
  for (const entry of ctx.seen.entries()) {
    const seen = entry[1];
    if (schema === entry[0]) {
      extractToDef(entry);
      continue;
    }
    if (ctx.external) {
      const ext = ctx.external.registry.get(entry[0])?.id;
      if (schema !== entry[0] && ext) {
        extractToDef(entry);
        continue;
      }
    }
    const id = ctx.metadataRegistry.get(entry[0])?.id;
    if (id) {
      extractToDef(entry);
      continue;
    }
    if (seen.cycle) {
      extractToDef(entry);
      continue;
    }
    if (seen.count > 1) {
      if (ctx.reused === "ref") {
        extractToDef(entry);
        continue;
      }
    }
  }
}
function finalize(ctx, schema) {
  const root = ctx.seen.get(schema);
  if (!root)
    throw new Error("Unprocessed schema. This is a bug in Zod.");
  const flattenRef = (zodSchema) => {
    const seen = ctx.seen.get(zodSchema);
    if (seen.ref === null)
      return;
    const schema = seen.def ?? seen.schema;
    const _cached = { ...schema };
    const ref = seen.ref;
    seen.ref = null;
    if (ref) {
      flattenRef(ref);
      const refSeen = ctx.seen.get(ref);
      const refSchema = refSeen.schema;
      if (refSchema.$ref && (ctx.target === "draft-07" || ctx.target === "draft-04" || ctx.target === "openapi-3.0")) {
        schema.allOf = schema.allOf ?? [];
        schema.allOf.push(refSchema);
      } else {
        Object.assign(schema, refSchema);
      }
      Object.assign(schema, _cached);
      const isParentRef = zodSchema._zod.parent === ref;
      if (isParentRef) {
        for (const key in schema) {
          if (key === "$ref" || key === "allOf")
            continue;
          if (!(key in _cached)) {
            delete schema[key];
          }
        }
      }
      if (refSchema.$ref && refSeen.def) {
        for (const key in schema) {
          if (key === "$ref" || key === "allOf")
            continue;
          if (key in refSeen.def && JSON.stringify(schema[key]) === JSON.stringify(refSeen.def[key])) {
            delete schema[key];
          }
        }
      }
    }
    const parent = zodSchema._zod.parent;
    if (parent && parent !== ref) {
      flattenRef(parent);
      const parentSeen = ctx.seen.get(parent);
      if (parentSeen?.schema.$ref) {
        schema.$ref = parentSeen.schema.$ref;
        if (parentSeen.def) {
          for (const key in schema) {
            if (key === "$ref" || key === "allOf")
              continue;
            if (key in parentSeen.def && JSON.stringify(schema[key]) === JSON.stringify(parentSeen.def[key])) {
              delete schema[key];
            }
          }
        }
      }
    }
    ctx.override({
      zodSchema,
      jsonSchema: schema,
      path: seen.path ?? []
    });
  };
  for (const entry of [...ctx.seen.entries()].reverse()) {
    flattenRef(entry[0]);
  }
  const result = {};
  if (ctx.target === "draft-2020-12") {
    result.$schema = "https://json-schema.org/draft/2020-12/schema";
  } else if (ctx.target === "draft-07") {
    result.$schema = "http://json-schema.org/draft-07/schema#";
  } else if (ctx.target === "draft-04") {
    result.$schema = "http://json-schema.org/draft-04/schema#";
  } else if (ctx.target === "openapi-3.0") {}
  if (ctx.external?.uri) {
    const id = ctx.external.registry.get(schema)?.id;
    if (!id)
      throw new Error("Schema is missing an `id` property");
    result.$id = ctx.external.uri(id);
  }
  Object.assign(result, root.def ?? root.schema);
  const rootMetaId = ctx.metadataRegistry.get(schema)?.id;
  if (rootMetaId !== undefined && result.id === rootMetaId)
    delete result.id;
  const defs = ctx.external?.defs ?? {};
  for (const entry of ctx.seen.entries()) {
    const seen = entry[1];
    if (seen.def && seen.defId) {
      if (seen.def.id === seen.defId)
        delete seen.def.id;
      defs[seen.defId] = seen.def;
    }
  }
  if (ctx.external) {} else {
    if (Object.keys(defs).length > 0) {
      if (ctx.target === "draft-2020-12") {
        result.$defs = defs;
      } else {
        result.definitions = defs;
      }
    }
  }
  try {
    const finalized = JSON.parse(JSON.stringify(result));
    Object.defineProperty(finalized, "~standard", {
      value: {
        ...schema["~standard"],
        jsonSchema: {
          input: createStandardJSONSchemaMethod(schema, "input", ctx.processors),
          output: createStandardJSONSchemaMethod(schema, "output", ctx.processors)
        }
      },
      enumerable: false,
      writable: false
    });
    return finalized;
  } catch (_err) {
    throw new Error("Error converting schema to JSON.");
  }
}
function isTransforming(_schema, _ctx) {
  const ctx = _ctx ?? { seen: new Set };
  if (ctx.seen.has(_schema))
    return false;
  ctx.seen.add(_schema);
  const def = _schema._zod.def;
  if (def.type === "transform")
    return true;
  if (def.type === "array")
    return isTransforming(def.element, ctx);
  if (def.type === "set")
    return isTransforming(def.valueType, ctx);
  if (def.type === "lazy")
    return isTransforming(def.getter(), ctx);
  if (def.type === "promise" || def.type === "optional" || def.type === "nonoptional" || def.type === "nullable" || def.type === "readonly" || def.type === "default" || def.type === "prefault") {
    return isTransforming(def.innerType, ctx);
  }
  if (def.type === "intersection") {
    return isTransforming(def.left, ctx) || isTransforming(def.right, ctx);
  }
  if (def.type === "record" || def.type === "map") {
    return isTransforming(def.keyType, ctx) || isTransforming(def.valueType, ctx);
  }
  if (def.type === "pipe") {
    if (_schema._zod.traits.has("$ZodCodec"))
      return true;
    return isTransforming(def.in, ctx) || isTransforming(def.out, ctx);
  }
  if (def.type === "object") {
    for (const key in def.shape) {
      if (isTransforming(def.shape[key], ctx))
        return true;
    }
    return false;
  }
  if (def.type === "union") {
    for (const option of def.options) {
      if (isTransforming(option, ctx))
        return true;
    }
    return false;
  }
  if (def.type === "tuple") {
    for (const item of def.items) {
      if (isTransforming(item, ctx))
        return true;
    }
    if (def.rest && isTransforming(def.rest, ctx))
      return true;
    return false;
  }
  return false;
}
var createToJSONSchemaMethod = (schema, processors = {}) => (params) => {
  const ctx = initializeContext({ ...params, processors });
  process2(schema, ctx);
  extractDefs(ctx, schema);
  return finalize(ctx, schema);
};
var createStandardJSONSchemaMethod = (schema, io, processors = {}) => (params) => {
  const { libraryOptions, target } = params ?? {};
  const ctx = initializeContext({ ...libraryOptions ?? {}, target, io, processors });
  process2(schema, ctx);
  extractDefs(ctx, schema);
  return finalize(ctx, schema);
};
// ../../ts-spaces/uno-multiplayer/node_modules/zod/v4/core/json-schema-processors.js
var formatMap = {
  guid: "uuid",
  url: "uri",
  datetime: "date-time",
  json_string: "json-string",
  regex: ""
};
var stringProcessor = (schema, ctx, _json, _params) => {
  const json = _json;
  json.type = "string";
  const { minimum, maximum, format, patterns, contentEncoding } = schema._zod.bag;
  if (typeof minimum === "number")
    json.minLength = minimum;
  if (typeof maximum === "number")
    json.maxLength = maximum;
  if (format) {
    json.format = formatMap[format] ?? format;
    if (json.format === "")
      delete json.format;
    if (format === "time") {
      delete json.format;
    }
  }
  if (contentEncoding)
    json.contentEncoding = contentEncoding;
  if (patterns && patterns.size > 0) {
    const regexes = [...patterns];
    if (regexes.length === 1)
      json.pattern = regexes[0].source;
    else if (regexes.length > 1) {
      json.allOf = [
        ...regexes.map((regex) => ({
          ...ctx.target === "draft-07" || ctx.target === "draft-04" || ctx.target === "openapi-3.0" ? { type: "string" } : {},
          pattern: regex.source
        }))
      ];
    }
  }
};
var numberProcessor = (schema, ctx, _json, _params) => {
  const json = _json;
  const { minimum, maximum, format, multipleOf, exclusiveMaximum, exclusiveMinimum } = schema._zod.bag;
  if (typeof format === "string" && format.includes("int"))
    json.type = "integer";
  else
    json.type = "number";
  const exMin = typeof exclusiveMinimum === "number" && exclusiveMinimum >= (minimum ?? Number.NEGATIVE_INFINITY);
  const exMax = typeof exclusiveMaximum === "number" && exclusiveMaximum <= (maximum ?? Number.POSITIVE_INFINITY);
  const legacy = ctx.target === "draft-04" || ctx.target === "openapi-3.0";
  if (exMin) {
    if (legacy) {
      json.minimum = exclusiveMinimum;
      json.exclusiveMinimum = true;
    } else {
      json.exclusiveMinimum = exclusiveMinimum;
    }
  } else if (typeof minimum === "number") {
    json.minimum = minimum;
  }
  if (exMax) {
    if (legacy) {
      json.maximum = exclusiveMaximum;
      json.exclusiveMaximum = true;
    } else {
      json.exclusiveMaximum = exclusiveMaximum;
    }
  } else if (typeof maximum === "number") {
    json.maximum = maximum;
  }
  if (typeof multipleOf === "number")
    json.multipleOf = multipleOf;
};
var booleanProcessor = (_schema, _ctx, json, _params) => {
  json.type = "boolean";
};
var neverProcessor = (_schema, _ctx, json, _params) => {
  json.not = {};
};
var unknownProcessor = (_schema, _ctx, _json, _params) => {};
var enumProcessor = (schema, _ctx, json, _params) => {
  const def = schema._zod.def;
  const values = getEnumValues(def.entries);
  if (values.every((v) => typeof v === "number"))
    json.type = "number";
  if (values.every((v) => typeof v === "string"))
    json.type = "string";
  json.enum = values;
};
var literalProcessor = (schema, ctx, json, _params) => {
  const def = schema._zod.def;
  const vals = [];
  for (const val of def.values) {
    if (val === undefined) {
      if (ctx.unrepresentable === "throw") {
        throw new Error("Literal `undefined` cannot be represented in JSON Schema");
      }
    } else if (typeof val === "bigint") {
      if (ctx.unrepresentable === "throw") {
        throw new Error("BigInt literals cannot be represented in JSON Schema");
      } else {
        vals.push(Number(val));
      }
    } else {
      vals.push(val);
    }
  }
  if (vals.length === 0) {} else if (vals.length === 1) {
    const val = vals[0];
    json.type = val === null ? "null" : typeof val;
    if (ctx.target === "draft-04" || ctx.target === "openapi-3.0") {
      json.enum = [val];
    } else {
      json.const = val;
    }
  } else {
    if (vals.every((v) => typeof v === "number"))
      json.type = "number";
    if (vals.every((v) => typeof v === "string"))
      json.type = "string";
    if (vals.every((v) => typeof v === "boolean"))
      json.type = "boolean";
    if (vals.every((v) => v === null))
      json.type = "null";
    json.enum = vals;
  }
};
var customProcessor = (_schema, ctx, _json, _params) => {
  if (ctx.unrepresentable === "throw") {
    throw new Error("Custom types cannot be represented in JSON Schema");
  }
};
var transformProcessor = (_schema, ctx, _json, _params) => {
  if (ctx.unrepresentable === "throw") {
    throw new Error("Transforms cannot be represented in JSON Schema");
  }
};
var arrayProcessor = (schema, ctx, _json, params) => {
  const json = _json;
  const def = schema._zod.def;
  const { minimum, maximum } = schema._zod.bag;
  if (typeof minimum === "number")
    json.minItems = minimum;
  if (typeof maximum === "number")
    json.maxItems = maximum;
  json.type = "array";
  json.items = process2(def.element, ctx, {
    ...params,
    path: [...params.path, "items"]
  });
};
var objectProcessor = (schema, ctx, _json, params) => {
  const json = _json;
  const def = schema._zod.def;
  json.type = "object";
  json.properties = {};
  const shape = def.shape;
  for (const key in shape) {
    json.properties[key] = process2(shape[key], ctx, {
      ...params,
      path: [...params.path, "properties", key]
    });
  }
  const allKeys = new Set(Object.keys(shape));
  const requiredKeys = new Set([...allKeys].filter((key) => {
    const v = def.shape[key]._zod;
    if (ctx.io === "input") {
      return v.optin === undefined;
    } else {
      return v.optout === undefined;
    }
  }));
  if (requiredKeys.size > 0) {
    json.required = Array.from(requiredKeys);
  }
  if (def.catchall?._zod.def.type === "never") {
    json.additionalProperties = false;
  } else if (!def.catchall) {
    if (ctx.io === "output")
      json.additionalProperties = false;
  } else if (def.catchall) {
    json.additionalProperties = process2(def.catchall, ctx, {
      ...params,
      path: [...params.path, "additionalProperties"]
    });
  }
};
var unionProcessor = (schema, ctx, json, params) => {
  const def = schema._zod.def;
  const isExclusive = def.inclusive === false;
  const options = def.options.map((x, i) => process2(x, ctx, {
    ...params,
    path: [...params.path, isExclusive ? "oneOf" : "anyOf", i]
  }));
  if (isExclusive) {
    json.oneOf = options;
  } else {
    json.anyOf = options;
  }
};
var intersectionProcessor = (schema, ctx, json, params) => {
  const def = schema._zod.def;
  const a = process2(def.left, ctx, {
    ...params,
    path: [...params.path, "allOf", 0]
  });
  const b = process2(def.right, ctx, {
    ...params,
    path: [...params.path, "allOf", 1]
  });
  const isSimpleIntersection = (val) => ("allOf" in val) && Object.keys(val).length === 1;
  const allOf = [
    ...isSimpleIntersection(a) ? a.allOf : [a],
    ...isSimpleIntersection(b) ? b.allOf : [b]
  ];
  json.allOf = allOf;
};
var recordProcessor = (schema, ctx, _json, params) => {
  const json = _json;
  const def = schema._zod.def;
  json.type = "object";
  const keyType = def.keyType;
  const keyBag = keyType._zod.bag;
  const patterns = keyBag?.patterns;
  if (def.mode === "loose" && patterns && patterns.size > 0) {
    const valueSchema = process2(def.valueType, ctx, {
      ...params,
      path: [...params.path, "patternProperties", "*"]
    });
    json.patternProperties = {};
    for (const pattern of patterns) {
      json.patternProperties[pattern.source] = valueSchema;
    }
  } else {
    if (ctx.target === "draft-07" || ctx.target === "draft-2020-12") {
      json.propertyNames = process2(def.keyType, ctx, {
        ...params,
        path: [...params.path, "propertyNames"]
      });
    }
    json.additionalProperties = process2(def.valueType, ctx, {
      ...params,
      path: [...params.path, "additionalProperties"]
    });
  }
  const keyValues = keyType._zod.values;
  if (keyValues) {
    const validKeyValues = [...keyValues].filter((v) => typeof v === "string" || typeof v === "number");
    if (validKeyValues.length > 0) {
      json.required = validKeyValues;
    }
  }
};
var nullableProcessor = (schema, ctx, json, params) => {
  const def = schema._zod.def;
  const inner = process2(def.innerType, ctx, params);
  const seen = ctx.seen.get(schema);
  if (ctx.target === "openapi-3.0") {
    seen.ref = def.innerType;
    json.nullable = true;
  } else {
    json.anyOf = [inner, { type: "null" }];
  }
};
var nonoptionalProcessor = (schema, ctx, _json, params) => {
  const def = schema._zod.def;
  process2(def.innerType, ctx, params);
  const seen = ctx.seen.get(schema);
  seen.ref = def.innerType;
};
var defaultProcessor = (schema, ctx, json, params) => {
  const def = schema._zod.def;
  process2(def.innerType, ctx, params);
  const seen = ctx.seen.get(schema);
  seen.ref = def.innerType;
  json.default = JSON.parse(JSON.stringify(def.defaultValue));
};
var prefaultProcessor = (schema, ctx, json, params) => {
  const def = schema._zod.def;
  process2(def.innerType, ctx, params);
  const seen = ctx.seen.get(schema);
  seen.ref = def.innerType;
  if (ctx.io === "input")
    json._prefault = JSON.parse(JSON.stringify(def.defaultValue));
};
var catchProcessor = (schema, ctx, json, params) => {
  const def = schema._zod.def;
  process2(def.innerType, ctx, params);
  const seen = ctx.seen.get(schema);
  seen.ref = def.innerType;
  let catchValue;
  try {
    catchValue = def.catchValue(undefined);
  } catch {
    throw new Error("Dynamic catch values are not supported in JSON Schema");
  }
  json.default = catchValue;
};
var pipeProcessor = (schema, ctx, _json, params) => {
  const def = schema._zod.def;
  const inIsTransform = def.in._zod.traits.has("$ZodTransform");
  const innerType = ctx.io === "input" ? inIsTransform ? def.out : def.in : def.out;
  process2(innerType, ctx, params);
  const seen = ctx.seen.get(schema);
  seen.ref = innerType;
};
var readonlyProcessor = (schema, ctx, json, params) => {
  const def = schema._zod.def;
  process2(def.innerType, ctx, params);
  const seen = ctx.seen.get(schema);
  seen.ref = def.innerType;
  json.readOnly = true;
};
var optionalProcessor = (schema, ctx, _json, params) => {
  const def = schema._zod.def;
  process2(def.innerType, ctx, params);
  const seen = ctx.seen.get(schema);
  seen.ref = def.innerType;
};
// ../../ts-spaces/uno-multiplayer/node_modules/zod/v4/classic/iso.js
var ZodISODateTime = /* @__PURE__ */ $constructor("ZodISODateTime", (inst, def) => {
  $ZodISODateTime.init(inst, def);
  ZodStringFormat.init(inst, def);
});
function datetime2(params) {
  return _isoDateTime(ZodISODateTime, params);
}
var ZodISODate = /* @__PURE__ */ $constructor("ZodISODate", (inst, def) => {
  $ZodISODate.init(inst, def);
  ZodStringFormat.init(inst, def);
});
function date2(params) {
  return _isoDate(ZodISODate, params);
}
var ZodISOTime = /* @__PURE__ */ $constructor("ZodISOTime", (inst, def) => {
  $ZodISOTime.init(inst, def);
  ZodStringFormat.init(inst, def);
});
function time2(params) {
  return _isoTime(ZodISOTime, params);
}
var ZodISODuration = /* @__PURE__ */ $constructor("ZodISODuration", (inst, def) => {
  $ZodISODuration.init(inst, def);
  ZodStringFormat.init(inst, def);
});
function duration2(params) {
  return _isoDuration(ZodISODuration, params);
}

// ../../ts-spaces/uno-multiplayer/node_modules/zod/v4/classic/errors.js
var initializer2 = (inst, issues) => {
  $ZodError.init(inst, issues);
  inst.name = "ZodError";
  Object.defineProperties(inst, {
    format: {
      value: (mapper) => formatError(inst, mapper)
    },
    flatten: {
      value: (mapper) => flattenError(inst, mapper)
    },
    addIssue: {
      value: (issue) => {
        inst.issues.push(issue);
        inst.message = JSON.stringify(inst.issues, jsonStringifyReplacer, 2);
      }
    },
    addIssues: {
      value: (issues) => {
        inst.issues.push(...issues);
        inst.message = JSON.stringify(inst.issues, jsonStringifyReplacer, 2);
      }
    },
    isEmpty: {
      get() {
        return inst.issues.length === 0;
      }
    }
  });
};
var ZodRealError = /* @__PURE__ */ $constructor("ZodError", initializer2, {
  Parent: Error
});

// ../../ts-spaces/uno-multiplayer/node_modules/zod/v4/classic/parse.js
var parse3 = /* @__PURE__ */ _parse(ZodRealError);
var parseAsync2 = /* @__PURE__ */ _parseAsync(ZodRealError);
var safeParse2 = /* @__PURE__ */ _safeParse(ZodRealError);
var safeParseAsync2 = /* @__PURE__ */ _safeParseAsync(ZodRealError);
var encode = /* @__PURE__ */ _encode(ZodRealError);
var decode = /* @__PURE__ */ _decode(ZodRealError);
var encodeAsync = /* @__PURE__ */ _encodeAsync(ZodRealError);
var decodeAsync = /* @__PURE__ */ _decodeAsync(ZodRealError);
var safeEncode = /* @__PURE__ */ _safeEncode(ZodRealError);
var safeDecode = /* @__PURE__ */ _safeDecode(ZodRealError);
var safeEncodeAsync = /* @__PURE__ */ _safeEncodeAsync(ZodRealError);
var safeDecodeAsync = /* @__PURE__ */ _safeDecodeAsync(ZodRealError);

// ../../ts-spaces/uno-multiplayer/node_modules/zod/v4/classic/schemas.js
var _installedGroups = /* @__PURE__ */ new WeakMap;
function _installLazyMethods(inst, group, methods) {
  const proto = Object.getPrototypeOf(inst);
  let installed = _installedGroups.get(proto);
  if (!installed) {
    installed = new Set;
    _installedGroups.set(proto, installed);
  }
  if (installed.has(group))
    return;
  installed.add(group);
  for (const key in methods) {
    const fn = methods[key];
    Object.defineProperty(proto, key, {
      configurable: true,
      enumerable: false,
      get() {
        const bound = fn.bind(this);
        Object.defineProperty(this, key, {
          configurable: true,
          writable: true,
          enumerable: true,
          value: bound
        });
        return bound;
      },
      set(v) {
        Object.defineProperty(this, key, {
          configurable: true,
          writable: true,
          enumerable: true,
          value: v
        });
      }
    });
  }
}
var ZodType = /* @__PURE__ */ $constructor("ZodType", (inst, def) => {
  $ZodType.init(inst, def);
  Object.assign(inst["~standard"], {
    jsonSchema: {
      input: createStandardJSONSchemaMethod(inst, "input"),
      output: createStandardJSONSchemaMethod(inst, "output")
    }
  });
  inst.toJSONSchema = createToJSONSchemaMethod(inst, {});
  inst.def = def;
  inst.type = def.type;
  Object.defineProperty(inst, "_def", { value: def });
  inst.parse = (data, params) => parse3(inst, data, params, { callee: inst.parse });
  inst.safeParse = (data, params) => safeParse2(inst, data, params);
  inst.parseAsync = async (data, params) => parseAsync2(inst, data, params, { callee: inst.parseAsync });
  inst.safeParseAsync = async (data, params) => safeParseAsync2(inst, data, params);
  inst.spa = inst.safeParseAsync;
  inst.encode = (data, params) => encode(inst, data, params);
  inst.decode = (data, params) => decode(inst, data, params);
  inst.encodeAsync = async (data, params) => encodeAsync(inst, data, params);
  inst.decodeAsync = async (data, params) => decodeAsync(inst, data, params);
  inst.safeEncode = (data, params) => safeEncode(inst, data, params);
  inst.safeDecode = (data, params) => safeDecode(inst, data, params);
  inst.safeEncodeAsync = async (data, params) => safeEncodeAsync(inst, data, params);
  inst.safeDecodeAsync = async (data, params) => safeDecodeAsync(inst, data, params);
  _installLazyMethods(inst, "ZodType", {
    check(...chks) {
      const def = this.def;
      return this.clone(mergeDefs(def, {
        checks: [
          ...def.checks ?? [],
          ...chks.map((ch) => typeof ch === "function" ? { _zod: { check: ch, def: { check: "custom" }, onattach: [] } } : ch)
        ]
      }), { parent: true });
    },
    with(...chks) {
      return this.check(...chks);
    },
    clone(def, params) {
      return clone(this, def, params);
    },
    brand() {
      return this;
    },
    register(reg, meta) {
      reg.add(this, meta);
      return this;
    },
    refine(check, params) {
      return this.check(refine(check, params));
    },
    superRefine(refinement, params) {
      return this.check(superRefine(refinement, params));
    },
    overwrite(fn) {
      return this.check(_overwrite(fn));
    },
    optional() {
      return optional(this);
    },
    exactOptional() {
      return exactOptional(this);
    },
    nullable() {
      return nullable(this);
    },
    nullish() {
      return optional(nullable(this));
    },
    nonoptional(params) {
      return nonoptional(this, params);
    },
    array() {
      return array(this);
    },
    or(arg) {
      return union2([this, arg]);
    },
    and(arg) {
      return intersection(this, arg);
    },
    transform(tx) {
      return pipe(this, transform(tx));
    },
    default(d) {
      return _default(this, d);
    },
    prefault(d) {
      return prefault(this, d);
    },
    catch(params) {
      return _catch(this, params);
    },
    pipe(target) {
      return pipe(this, target);
    },
    readonly() {
      return readonly(this);
    },
    describe(description) {
      const cl = this.clone();
      globalRegistry.add(cl, { description });
      return cl;
    },
    meta(...args) {
      if (args.length === 0)
        return globalRegistry.get(this);
      const cl = this.clone();
      globalRegistry.add(cl, args[0]);
      return cl;
    },
    isOptional() {
      return this.safeParse(undefined).success;
    },
    isNullable() {
      return this.safeParse(null).success;
    },
    apply(fn) {
      return fn(this);
    }
  });
  Object.defineProperty(inst, "description", {
    get() {
      return globalRegistry.get(inst)?.description;
    },
    configurable: true
  });
  return inst;
});
var _ZodString = /* @__PURE__ */ $constructor("_ZodString", (inst, def) => {
  $ZodString.init(inst, def);
  ZodType.init(inst, def);
  inst._zod.processJSONSchema = (ctx, json, params) => stringProcessor(inst, ctx, json, params);
  const bag = inst._zod.bag;
  inst.format = bag.format ?? null;
  inst.minLength = bag.minimum ?? null;
  inst.maxLength = bag.maximum ?? null;
  _installLazyMethods(inst, "_ZodString", {
    regex(...args) {
      return this.check(_regex(...args));
    },
    includes(...args) {
      return this.check(_includes(...args));
    },
    startsWith(...args) {
      return this.check(_startsWith(...args));
    },
    endsWith(...args) {
      return this.check(_endsWith(...args));
    },
    min(...args) {
      return this.check(_minLength(...args));
    },
    max(...args) {
      return this.check(_maxLength(...args));
    },
    length(...args) {
      return this.check(_length(...args));
    },
    nonempty(...args) {
      return this.check(_minLength(1, ...args));
    },
    lowercase(params) {
      return this.check(_lowercase(params));
    },
    uppercase(params) {
      return this.check(_uppercase(params));
    },
    trim() {
      return this.check(_trim());
    },
    normalize(...args) {
      return this.check(_normalize(...args));
    },
    toLowerCase() {
      return this.check(_toLowerCase());
    },
    toUpperCase() {
      return this.check(_toUpperCase());
    },
    slugify() {
      return this.check(_slugify());
    }
  });
});
var ZodString = /* @__PURE__ */ $constructor("ZodString", (inst, def) => {
  $ZodString.init(inst, def);
  _ZodString.init(inst, def);
  inst.email = (params) => inst.check(_email(ZodEmail, params));
  inst.url = (params) => inst.check(_url(ZodURL, params));
  inst.jwt = (params) => inst.check(_jwt(ZodJWT, params));
  inst.emoji = (params) => inst.check(_emoji2(ZodEmoji, params));
  inst.guid = (params) => inst.check(_guid(ZodGUID, params));
  inst.uuid = (params) => inst.check(_uuid(ZodUUID, params));
  inst.uuidv4 = (params) => inst.check(_uuidv4(ZodUUID, params));
  inst.uuidv6 = (params) => inst.check(_uuidv6(ZodUUID, params));
  inst.uuidv7 = (params) => inst.check(_uuidv7(ZodUUID, params));
  inst.nanoid = (params) => inst.check(_nanoid(ZodNanoID, params));
  inst.guid = (params) => inst.check(_guid(ZodGUID, params));
  inst.cuid = (params) => inst.check(_cuid(ZodCUID, params));
  inst.cuid2 = (params) => inst.check(_cuid2(ZodCUID2, params));
  inst.ulid = (params) => inst.check(_ulid(ZodULID, params));
  inst.base64 = (params) => inst.check(_base64(ZodBase64, params));
  inst.base64url = (params) => inst.check(_base64url(ZodBase64URL, params));
  inst.xid = (params) => inst.check(_xid(ZodXID, params));
  inst.ksuid = (params) => inst.check(_ksuid(ZodKSUID, params));
  inst.ipv4 = (params) => inst.check(_ipv4(ZodIPv4, params));
  inst.ipv6 = (params) => inst.check(_ipv6(ZodIPv6, params));
  inst.cidrv4 = (params) => inst.check(_cidrv4(ZodCIDRv4, params));
  inst.cidrv6 = (params) => inst.check(_cidrv6(ZodCIDRv6, params));
  inst.e164 = (params) => inst.check(_e164(ZodE164, params));
  inst.datetime = (params) => inst.check(datetime2(params));
  inst.date = (params) => inst.check(date2(params));
  inst.time = (params) => inst.check(time2(params));
  inst.duration = (params) => inst.check(duration2(params));
});
function string2(params) {
  return _string(ZodString, params);
}
var ZodStringFormat = /* @__PURE__ */ $constructor("ZodStringFormat", (inst, def) => {
  $ZodStringFormat.init(inst, def);
  _ZodString.init(inst, def);
});
var ZodEmail = /* @__PURE__ */ $constructor("ZodEmail", (inst, def) => {
  $ZodEmail.init(inst, def);
  ZodStringFormat.init(inst, def);
});
var ZodGUID = /* @__PURE__ */ $constructor("ZodGUID", (inst, def) => {
  $ZodGUID.init(inst, def);
  ZodStringFormat.init(inst, def);
});
var ZodUUID = /* @__PURE__ */ $constructor("ZodUUID", (inst, def) => {
  $ZodUUID.init(inst, def);
  ZodStringFormat.init(inst, def);
});
var ZodURL = /* @__PURE__ */ $constructor("ZodURL", (inst, def) => {
  $ZodURL.init(inst, def);
  ZodStringFormat.init(inst, def);
});
var ZodEmoji = /* @__PURE__ */ $constructor("ZodEmoji", (inst, def) => {
  $ZodEmoji.init(inst, def);
  ZodStringFormat.init(inst, def);
});
var ZodNanoID = /* @__PURE__ */ $constructor("ZodNanoID", (inst, def) => {
  $ZodNanoID.init(inst, def);
  ZodStringFormat.init(inst, def);
});
var ZodCUID = /* @__PURE__ */ $constructor("ZodCUID", (inst, def) => {
  $ZodCUID.init(inst, def);
  ZodStringFormat.init(inst, def);
});
var ZodCUID2 = /* @__PURE__ */ $constructor("ZodCUID2", (inst, def) => {
  $ZodCUID2.init(inst, def);
  ZodStringFormat.init(inst, def);
});
var ZodULID = /* @__PURE__ */ $constructor("ZodULID", (inst, def) => {
  $ZodULID.init(inst, def);
  ZodStringFormat.init(inst, def);
});
var ZodXID = /* @__PURE__ */ $constructor("ZodXID", (inst, def) => {
  $ZodXID.init(inst, def);
  ZodStringFormat.init(inst, def);
});
var ZodKSUID = /* @__PURE__ */ $constructor("ZodKSUID", (inst, def) => {
  $ZodKSUID.init(inst, def);
  ZodStringFormat.init(inst, def);
});
var ZodIPv4 = /* @__PURE__ */ $constructor("ZodIPv4", (inst, def) => {
  $ZodIPv4.init(inst, def);
  ZodStringFormat.init(inst, def);
});
var ZodIPv6 = /* @__PURE__ */ $constructor("ZodIPv6", (inst, def) => {
  $ZodIPv6.init(inst, def);
  ZodStringFormat.init(inst, def);
});
var ZodCIDRv4 = /* @__PURE__ */ $constructor("ZodCIDRv4", (inst, def) => {
  $ZodCIDRv4.init(inst, def);
  ZodStringFormat.init(inst, def);
});
var ZodCIDRv6 = /* @__PURE__ */ $constructor("ZodCIDRv6", (inst, def) => {
  $ZodCIDRv6.init(inst, def);
  ZodStringFormat.init(inst, def);
});
var ZodBase64 = /* @__PURE__ */ $constructor("ZodBase64", (inst, def) => {
  $ZodBase64.init(inst, def);
  ZodStringFormat.init(inst, def);
});
var ZodBase64URL = /* @__PURE__ */ $constructor("ZodBase64URL", (inst, def) => {
  $ZodBase64URL.init(inst, def);
  ZodStringFormat.init(inst, def);
});
var ZodE164 = /* @__PURE__ */ $constructor("ZodE164", (inst, def) => {
  $ZodE164.init(inst, def);
  ZodStringFormat.init(inst, def);
});
var ZodJWT = /* @__PURE__ */ $constructor("ZodJWT", (inst, def) => {
  $ZodJWT.init(inst, def);
  ZodStringFormat.init(inst, def);
});
var ZodNumber = /* @__PURE__ */ $constructor("ZodNumber", (inst, def) => {
  $ZodNumber.init(inst, def);
  ZodType.init(inst, def);
  inst._zod.processJSONSchema = (ctx, json, params) => numberProcessor(inst, ctx, json, params);
  _installLazyMethods(inst, "ZodNumber", {
    gt(value, params) {
      return this.check(_gt(value, params));
    },
    gte(value, params) {
      return this.check(_gte(value, params));
    },
    min(value, params) {
      return this.check(_gte(value, params));
    },
    lt(value, params) {
      return this.check(_lt(value, params));
    },
    lte(value, params) {
      return this.check(_lte(value, params));
    },
    max(value, params) {
      return this.check(_lte(value, params));
    },
    int(params) {
      return this.check(int(params));
    },
    safe(params) {
      return this.check(int(params));
    },
    positive(params) {
      return this.check(_gt(0, params));
    },
    nonnegative(params) {
      return this.check(_gte(0, params));
    },
    negative(params) {
      return this.check(_lt(0, params));
    },
    nonpositive(params) {
      return this.check(_lte(0, params));
    },
    multipleOf(value, params) {
      return this.check(_multipleOf(value, params));
    },
    step(value, params) {
      return this.check(_multipleOf(value, params));
    },
    finite() {
      return this;
    }
  });
  const bag = inst._zod.bag;
  inst.minValue = Math.max(bag.minimum ?? Number.NEGATIVE_INFINITY, bag.exclusiveMinimum ?? Number.NEGATIVE_INFINITY) ?? null;
  inst.maxValue = Math.min(bag.maximum ?? Number.POSITIVE_INFINITY, bag.exclusiveMaximum ?? Number.POSITIVE_INFINITY) ?? null;
  inst.isInt = (bag.format ?? "").includes("int") || Number.isSafeInteger(bag.multipleOf ?? 0.5);
  inst.isFinite = true;
  inst.format = bag.format ?? null;
});
function number2(params) {
  return _number(ZodNumber, params);
}
var ZodNumberFormat = /* @__PURE__ */ $constructor("ZodNumberFormat", (inst, def) => {
  $ZodNumberFormat.init(inst, def);
  ZodNumber.init(inst, def);
});
function int(params) {
  return _int(ZodNumberFormat, params);
}
var ZodBoolean = /* @__PURE__ */ $constructor("ZodBoolean", (inst, def) => {
  $ZodBoolean.init(inst, def);
  ZodType.init(inst, def);
  inst._zod.processJSONSchema = (ctx, json, params) => booleanProcessor(inst, ctx, json, params);
});
function boolean2(params) {
  return _boolean(ZodBoolean, params);
}
var ZodUnknown = /* @__PURE__ */ $constructor("ZodUnknown", (inst, def) => {
  $ZodUnknown.init(inst, def);
  ZodType.init(inst, def);
  inst._zod.processJSONSchema = (ctx, json, params) => unknownProcessor(inst, ctx, json, params);
});
function unknown() {
  return _unknown(ZodUnknown);
}
var ZodNever = /* @__PURE__ */ $constructor("ZodNever", (inst, def) => {
  $ZodNever.init(inst, def);
  ZodType.init(inst, def);
  inst._zod.processJSONSchema = (ctx, json, params) => neverProcessor(inst, ctx, json, params);
});
function never(params) {
  return _never(ZodNever, params);
}
var ZodArray = /* @__PURE__ */ $constructor("ZodArray", (inst, def) => {
  $ZodArray.init(inst, def);
  ZodType.init(inst, def);
  inst._zod.processJSONSchema = (ctx, json, params) => arrayProcessor(inst, ctx, json, params);
  inst.element = def.element;
  _installLazyMethods(inst, "ZodArray", {
    min(n, params) {
      return this.check(_minLength(n, params));
    },
    nonempty(params) {
      return this.check(_minLength(1, params));
    },
    max(n, params) {
      return this.check(_maxLength(n, params));
    },
    length(n, params) {
      return this.check(_length(n, params));
    },
    unwrap() {
      return this.element;
    }
  });
});
function array(element, params) {
  return _array(ZodArray, element, params);
}
var ZodObject = /* @__PURE__ */ $constructor("ZodObject", (inst, def) => {
  $ZodObjectJIT.init(inst, def);
  ZodType.init(inst, def);
  inst._zod.processJSONSchema = (ctx, json, params) => objectProcessor(inst, ctx, json, params);
  defineLazy(inst, "shape", () => {
    return def.shape;
  });
  _installLazyMethods(inst, "ZodObject", {
    keyof() {
      return _enum(Object.keys(this._zod.def.shape));
    },
    catchall(catchall) {
      return this.clone({ ...this._zod.def, catchall });
    },
    passthrough() {
      return this.clone({ ...this._zod.def, catchall: unknown() });
    },
    loose() {
      return this.clone({ ...this._zod.def, catchall: unknown() });
    },
    strict() {
      return this.clone({ ...this._zod.def, catchall: never() });
    },
    strip() {
      return this.clone({ ...this._zod.def, catchall: undefined });
    },
    extend(incoming) {
      return extend(this, incoming);
    },
    safeExtend(incoming) {
      return safeExtend(this, incoming);
    },
    merge(other) {
      return merge(this, other);
    },
    pick(mask) {
      return pick(this, mask);
    },
    omit(mask) {
      return omit(this, mask);
    },
    partial(...args) {
      return partial(ZodOptional, this, args[0]);
    },
    required(...args) {
      return required(ZodNonOptional, this, args[0]);
    }
  });
});
function object(shape, params) {
  const def = {
    type: "object",
    shape: shape ?? {},
    ...normalizeParams(params)
  };
  return new ZodObject(def);
}
var ZodUnion = /* @__PURE__ */ $constructor("ZodUnion", (inst, def) => {
  $ZodUnion.init(inst, def);
  ZodType.init(inst, def);
  inst._zod.processJSONSchema = (ctx, json, params) => unionProcessor(inst, ctx, json, params);
  inst.options = def.options;
});
function union2(options, params) {
  return new ZodUnion({
    type: "union",
    options,
    ...normalizeParams(params)
  });
}
var ZodIntersection = /* @__PURE__ */ $constructor("ZodIntersection", (inst, def) => {
  $ZodIntersection.init(inst, def);
  ZodType.init(inst, def);
  inst._zod.processJSONSchema = (ctx, json, params) => intersectionProcessor(inst, ctx, json, params);
});
function intersection(left, right) {
  return new ZodIntersection({
    type: "intersection",
    left,
    right
  });
}
var ZodRecord = /* @__PURE__ */ $constructor("ZodRecord", (inst, def) => {
  $ZodRecord.init(inst, def);
  ZodType.init(inst, def);
  inst._zod.processJSONSchema = (ctx, json, params) => recordProcessor(inst, ctx, json, params);
  inst.keyType = def.keyType;
  inst.valueType = def.valueType;
});
function record(keyType, valueType, params) {
  if (!valueType || !valueType._zod) {
    return new ZodRecord({
      type: "record",
      keyType: string2(),
      valueType: keyType,
      ...normalizeParams(valueType)
    });
  }
  return new ZodRecord({
    type: "record",
    keyType,
    valueType,
    ...normalizeParams(params)
  });
}
var ZodEnum = /* @__PURE__ */ $constructor("ZodEnum", (inst, def) => {
  $ZodEnum.init(inst, def);
  ZodType.init(inst, def);
  inst._zod.processJSONSchema = (ctx, json, params) => enumProcessor(inst, ctx, json, params);
  inst.enum = def.entries;
  inst.options = Object.values(def.entries);
  const keys = new Set(Object.keys(def.entries));
  inst.extract = (values, params) => {
    const newEntries = {};
    for (const value of values) {
      if (keys.has(value)) {
        newEntries[value] = def.entries[value];
      } else
        throw new Error(`Key ${value} not found in enum`);
    }
    return new ZodEnum({
      ...def,
      checks: [],
      ...normalizeParams(params),
      entries: newEntries
    });
  };
  inst.exclude = (values, params) => {
    const newEntries = { ...def.entries };
    for (const value of values) {
      if (keys.has(value)) {
        delete newEntries[value];
      } else
        throw new Error(`Key ${value} not found in enum`);
    }
    return new ZodEnum({
      ...def,
      checks: [],
      ...normalizeParams(params),
      entries: newEntries
    });
  };
});
function _enum(values, params) {
  const entries = Array.isArray(values) ? Object.fromEntries(values.map((v) => [v, v])) : values;
  return new ZodEnum({
    type: "enum",
    entries,
    ...normalizeParams(params)
  });
}
var ZodLiteral = /* @__PURE__ */ $constructor("ZodLiteral", (inst, def) => {
  $ZodLiteral.init(inst, def);
  ZodType.init(inst, def);
  inst._zod.processJSONSchema = (ctx, json, params) => literalProcessor(inst, ctx, json, params);
  inst.values = new Set(def.values);
  Object.defineProperty(inst, "value", {
    get() {
      if (def.values.length > 1) {
        throw new Error("This schema contains multiple valid literal values. Use `.values` instead.");
      }
      return def.values[0];
    }
  });
});
function literal(value, params) {
  return new ZodLiteral({
    type: "literal",
    values: Array.isArray(value) ? value : [value],
    ...normalizeParams(params)
  });
}
var ZodTransform = /* @__PURE__ */ $constructor("ZodTransform", (inst, def) => {
  $ZodTransform.init(inst, def);
  ZodType.init(inst, def);
  inst._zod.processJSONSchema = (ctx, json, params) => transformProcessor(inst, ctx, json, params);
  inst._zod.parse = (payload, _ctx) => {
    if (_ctx.direction === "backward") {
      throw new $ZodEncodeError(inst.constructor.name);
    }
    payload.addIssue = (issue2) => {
      if (typeof issue2 === "string") {
        payload.issues.push(issue(issue2, payload.value, def));
      } else {
        const _issue = issue2;
        if (_issue.fatal)
          _issue.continue = false;
        _issue.code ?? (_issue.code = "custom");
        _issue.input ?? (_issue.input = payload.value);
        _issue.inst ?? (_issue.inst = inst);
        payload.issues.push(issue(_issue));
      }
    };
    const output = def.transform(payload.value, payload);
    if (output instanceof Promise) {
      return output.then((output) => {
        payload.value = output;
        payload.fallback = true;
        return payload;
      });
    }
    payload.value = output;
    payload.fallback = true;
    return payload;
  };
});
function transform(fn) {
  return new ZodTransform({
    type: "transform",
    transform: fn
  });
}
var ZodOptional = /* @__PURE__ */ $constructor("ZodOptional", (inst, def) => {
  $ZodOptional.init(inst, def);
  ZodType.init(inst, def);
  inst._zod.processJSONSchema = (ctx, json, params) => optionalProcessor(inst, ctx, json, params);
  inst.unwrap = () => inst._zod.def.innerType;
});
function optional(innerType) {
  return new ZodOptional({
    type: "optional",
    innerType
  });
}
var ZodExactOptional = /* @__PURE__ */ $constructor("ZodExactOptional", (inst, def) => {
  $ZodExactOptional.init(inst, def);
  ZodType.init(inst, def);
  inst._zod.processJSONSchema = (ctx, json, params) => optionalProcessor(inst, ctx, json, params);
  inst.unwrap = () => inst._zod.def.innerType;
});
function exactOptional(innerType) {
  return new ZodExactOptional({
    type: "optional",
    innerType
  });
}
var ZodNullable = /* @__PURE__ */ $constructor("ZodNullable", (inst, def) => {
  $ZodNullable.init(inst, def);
  ZodType.init(inst, def);
  inst._zod.processJSONSchema = (ctx, json, params) => nullableProcessor(inst, ctx, json, params);
  inst.unwrap = () => inst._zod.def.innerType;
});
function nullable(innerType) {
  return new ZodNullable({
    type: "nullable",
    innerType
  });
}
var ZodDefault = /* @__PURE__ */ $constructor("ZodDefault", (inst, def) => {
  $ZodDefault.init(inst, def);
  ZodType.init(inst, def);
  inst._zod.processJSONSchema = (ctx, json, params) => defaultProcessor(inst, ctx, json, params);
  inst.unwrap = () => inst._zod.def.innerType;
  inst.removeDefault = inst.unwrap;
});
function _default(innerType, defaultValue) {
  return new ZodDefault({
    type: "default",
    innerType,
    get defaultValue() {
      return typeof defaultValue === "function" ? defaultValue() : shallowClone(defaultValue);
    }
  });
}
var ZodPrefault = /* @__PURE__ */ $constructor("ZodPrefault", (inst, def) => {
  $ZodPrefault.init(inst, def);
  ZodType.init(inst, def);
  inst._zod.processJSONSchema = (ctx, json, params) => prefaultProcessor(inst, ctx, json, params);
  inst.unwrap = () => inst._zod.def.innerType;
});
function prefault(innerType, defaultValue) {
  return new ZodPrefault({
    type: "prefault",
    innerType,
    get defaultValue() {
      return typeof defaultValue === "function" ? defaultValue() : shallowClone(defaultValue);
    }
  });
}
var ZodNonOptional = /* @__PURE__ */ $constructor("ZodNonOptional", (inst, def) => {
  $ZodNonOptional.init(inst, def);
  ZodType.init(inst, def);
  inst._zod.processJSONSchema = (ctx, json, params) => nonoptionalProcessor(inst, ctx, json, params);
  inst.unwrap = () => inst._zod.def.innerType;
});
function nonoptional(innerType, params) {
  return new ZodNonOptional({
    type: "nonoptional",
    innerType,
    ...normalizeParams(params)
  });
}
var ZodCatch = /* @__PURE__ */ $constructor("ZodCatch", (inst, def) => {
  $ZodCatch.init(inst, def);
  ZodType.init(inst, def);
  inst._zod.processJSONSchema = (ctx, json, params) => catchProcessor(inst, ctx, json, params);
  inst.unwrap = () => inst._zod.def.innerType;
  inst.removeCatch = inst.unwrap;
});
function _catch(innerType, catchValue) {
  return new ZodCatch({
    type: "catch",
    innerType,
    catchValue: typeof catchValue === "function" ? catchValue : () => catchValue
  });
}
var ZodPipe = /* @__PURE__ */ $constructor("ZodPipe", (inst, def) => {
  $ZodPipe.init(inst, def);
  ZodType.init(inst, def);
  inst._zod.processJSONSchema = (ctx, json, params) => pipeProcessor(inst, ctx, json, params);
  inst.in = def.in;
  inst.out = def.out;
});
function pipe(in_, out) {
  return new ZodPipe({
    type: "pipe",
    in: in_,
    out
  });
}
var ZodReadonly = /* @__PURE__ */ $constructor("ZodReadonly", (inst, def) => {
  $ZodReadonly.init(inst, def);
  ZodType.init(inst, def);
  inst._zod.processJSONSchema = (ctx, json, params) => readonlyProcessor(inst, ctx, json, params);
  inst.unwrap = () => inst._zod.def.innerType;
});
function readonly(innerType) {
  return new ZodReadonly({
    type: "readonly",
    innerType
  });
}
var ZodCustom = /* @__PURE__ */ $constructor("ZodCustom", (inst, def) => {
  $ZodCustom.init(inst, def);
  ZodType.init(inst, def);
  inst._zod.processJSONSchema = (ctx, json, params) => customProcessor(inst, ctx, json, params);
});
function refine(fn, _params = {}) {
  return _refine(ZodCustom, fn, _params);
}
function superRefine(fn, params) {
  return _superRefine(fn, params);
}
// src/space-sdk-shim.ts
function defineAction(def) {
  return def;
}

// src/schema.ts
var rooms = sqliteTable("rooms", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  code: text("code").notNull().unique(),
  hostKey: text("host_key").notNull(),
  phase: text("phase").notNull(),
  isPublic: integer("is_public").notNull().default(0),
  state: text("state").notNull(),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date)
});
var messages = sqliteTable("messages", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  roomId: integer("room_id").notNull(),
  senderKey: text("sender_key").notNull(),
  name: text("name").notNull(),
  avatar: text("avatar").notNull(),
  avatarKey: text("avatar_key"),
  text: text("text").notNull(),
  kind: text("kind").notNull(),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date)
});
var playerStats = sqliteTable("player_stats", {
  identityKey: text("identity_key").primaryKey(),
  name: text("name").notNull(),
  avatar: text("avatar").notNull(),
  avatarKey: text("avatar_key"),
  wins: integer("wins").notNull().default(0),
  games: integer("games").notNull().default(0),
  abandoned: integer("abandoned").notNull().default(0),
  points: integer("points").notNull().default(0),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date)
});
var tournaments = sqliteTable("tournaments", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  code: text("code").notNull().unique(),
  hostKey: text("host_key").notNull(),
  phase: text("phase").notNull(),
  state: text("state").notNull(),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date)
});
var playerProfiles = sqliteTable("player_profiles", {
  identityKey: text("identity_key").primaryKey(),
  publicId: text("public_id").notNull().unique(),
  name: text("name").notNull(),
  avatar: text("avatar").notNull(),
  avatarKey: text("avatar_key"),
  netSlow: integer("net_slow").notNull().default(0),
  netAt: integer("net_at", { mode: "timestamp_ms" }),
  lastSeenAt: integer("last_seen_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date)
});
var friendships = sqliteTable("friendships", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  requesterKey: text("requester_key").notNull(),
  addresseeKey: text("addressee_key").notNull(),
  status: text("status").notNull(),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date)
});
var gameInvites = sqliteTable("game_invites", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  fromKey: text("from_key").notNull(),
  toKey: text("to_key").notNull(),
  roomCode: text("room_code").notNull(),
  status: text("status").notNull(),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date),
  expiresAt: integer("expires_at", { mode: "timestamp_ms" }).notNull()
});
var pushSubscriptions = sqliteTable("push_subscriptions", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  identityKey: text("identity_key").notNull(),
  endpoint: text("endpoint").notNull().unique(),
  p256dh: text("p256dh").notNull(),
  auth: text("auth").notNull(),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date)
});
var fcmTokens = sqliteTable("fcm_tokens", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  identityKey: text("identity_key").notNull(),
  token: text("token").notNull().unique(),
  platform: text("platform").notNull().default("android"),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date)
});
var serverConfig = sqliteTable("server_config", {
  key: text("key").primaryKey(),
  value: text("value").notNull()
});
var voiceSignals = sqliteTable("voice_signals", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  roomCode: text("room_code").notNull(),
  fromSeat: integer("from_seat").notNull(),
  toSeat: integer("to_seat").notNull(),
  kind: text("kind").notNull(),
  payload: text("payload").notNull(),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date)
});
var privateMessages = sqliteTable("private_messages", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  fromKey: text("from_key").notNull(),
  toKey: text("to_key").notNull(),
  text: text("text").notNull(),
  readAt: integer("read_at", { mode: "timestamp_ms" }),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date)
});
var googleAccounts = sqliteTable("google_accounts", {
  googleSub: text("google_sub").primaryKey(),
  identityKey: text("identity_key").notNull().unique(),
  email: text("email").notNull(),
  name: text("name").notNull().default(""),
  picture: text("picture"),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date)
});
var userAccounts = sqliteTable("user_accounts", {
  usernameKey: text("username_key").primaryKey(),
  username: text("username").notNull(),
  identityKey: text("identity_key").notNull().unique(),
  passwordHash: text("password_hash").notNull(),
  failedAttempts: integer("failed_attempts").notNull().default(0),
  lockedUntil: integer("locked_until", { mode: "timestamp_ms" }),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date)
});
var dailyStats = sqliteTable("daily_stats", {
  identityKey: text("identity_key").notNull(),
  day: text("day").notNull(),
  name: text("name").notNull(),
  avatar: text("avatar").notNull(),
  avatarKey: text("avatar_key"),
  wins: integer("wins").notNull().default(0),
  games: integer("games").notNull().default(0),
  points: integer("points").notNull().default(0),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date)
}, (t) => [primaryKey({ columns: [t.identityKey, t.day] })]);
var tournamentTrophies = sqliteTable("tournament_trophies", {
  identityKey: text("identity_key").notNull(),
  tournamentCode: text("tournament_code").notNull(),
  title: text("title").notNull(),
  points: integer("points").notNull().default(0),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date)
}, (t) => [primaryKey({ columns: [t.tournamentCode, t.identityKey] })]);
var playerWallet = sqliteTable("player_wallet", {
  identityKey: text("identity_key").primaryKey(),
  xpBalance: integer("xp_balance").notNull().default(0),
  owned: text("owned").notNull().default("[]"),
  equipped: text("equipped").notNull().default("{}"),
  tickets: integer("tickets").notNull().default(0),
  lastGames: integer("last_games").notNull().default(0),
  lastWins: integer("last_wins").notNull().default(0),
  dailyClaimDay: text("daily_claim_day"),
  dailyStreak: integer("daily_streak").notNull().default(0),
  redeemed: text("redeemed").notNull().default("[]"),
  coins: integer("coins").notNull().default(500),
  seasonXp: integer("season_xp").notNull().default(0),
  doubleUntil: integer("double_until", { mode: "timestamp_ms" }),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date)
});
var xpTransfers = sqliteTable("xp_transfers", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  fromKey: text("from_key").notNull(),
  toKey: text("to_key").notNull(),
  amount: integer("amount").notNull(),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date)
});

// src/actions.ts
var COLORS = ["R", "Y", "G", "B"];
var COLOR_BN = { R: "লাল", Y: "হলুদ", G: "সবুজ", B: "নীল" };
var BOT_NAMES = ["রোবো রানা", "কার্ড কিং", "ঝটপট জসিম", "টার্বো টুনি", "ম্যাজিক মনা", "স্পিডি সুমন"];
var BOT_AVATARS = ["\uD83E\uDD16", "\uD83D\uDC51", "\uD83E\uDD8A", "\uD83D\uDC3C", "\uD83E\uDD81", "\uD83D\uDC38"];
var REACTIONS = ["\uD83D\uDE02", "\uD83D\uDE31", "\uD83D\uDD25", "\uD83D\uDC4F", "\uD83D\uDE0E", "\uD83E\uDD2F", "\uD83D\uDC80", "❤️", "\uD83D\uDC4D", "\uD83C\uDF89"];
var SPECTATOR_REACTIONS = ["\uD83D\uDC40", "\uD83C\uDF7F", "\uD83D\uDE4C", "\uD83E\uDEE3", "\uD83E\uDD23", "\uD83D\uDE2C", "\uD83E\uDD73", "\uD83D\uDE2E"];
var ALL_REACTIONS = [...REACTIONS, ...SPECTATOR_REACTIONS];
var VOICE_EFFECTS = ["normal", "chipmunk", "deep", "robot", "echo"];
var GIF_IDS = [
  "plus4",
  "uno",
  "haha",
  "oops",
  "win",
  "hurry",
  "wait",
  "skip",
  "reverse",
  "tea",
  "luck",
  "fire",
  "dhora",
  "kanna",
  "boss",
  "ghum",
  "maf",
  "palao",
  "noob",
  "josh",
  "bhoy",
  "sesh",
  "chup",
  "kopal",
  "vlaugh",
  "vshock",
  "vwin",
  "vangry",
  "vlose",
  "vsleep",
  "vlove",
  "vfire",
  "vdarun",
  "vcry",
  "dhakka",
  "ultapalta",
  "bapre",
  "sera",
  "ahare",
  "rag",
  "moja",
  "champion",
  "boka",
  "tali",
  "wow",
  "thanda"
];
var LEVEL_TITLES = [
  [1, "নতুন খেলোয়াড়"],
  [3, "কার্ড শিকারি"],
  [5, "টেবিলের যোদ্ধা"],
  [8, "UNO মাস্টার"],
  [12, "কার্ড সম্রাট"],
  [18, "কিংবদন্তি"]
];
function levelInfo(wins, games, points) {
  const xp = wins * 250 + games * 60 + points * 2;
  let level = 1;
  let floor = 0;
  let span = 100;
  while (xp >= floor + span && level < 99) {
    floor += span;
    level += 1;
    span = Math.round(100 * Math.pow(level, 1.35));
  }
  const title = [...LEVEL_TITLES].reverse().find(([min]) => level >= min)?.[1] ?? "নতুন খেলোয়াড়";
  return {
    xp,
    level,
    title,
    intoLevel: xp - floor,
    nextLevelXp: span,
    progress: Math.min(1, (xp - floor) / span)
  };
}
var levelSchema = object({
  xp: number2(),
  level: number2(),
  title: string2(),
  intoLevel: number2(),
  nextLevelXp: number2(),
  progress: number2()
});
var publicStatsSchema = object({
  wins: number2(),
  games: number2(),
  abandoned: number2(),
  points: number2(),
  level: levelSchema
});
function publicStats(row) {
  const wins = row?.wins ?? 0;
  const games = row?.games ?? 0;
  const points = row?.points ?? 0;
  return {
    wins,
    games,
    abandoned: row?.abandoned ?? 0,
    points,
    level: levelInfo(wins, games, points)
  };
}
function identityKey(ctx, clientKey) {
  const v = ctx.viewer;
  if (v?.source === "peer")
    return `peer:${v.museId}`;
  if (v?.source === "local") {
    if (v.onBehalfOf)
      return `peer:${v.onBehalfOf.museId}`;
    if (v.isOwner)
      return `owner:${v.ownerUserId}`;
  }
  return `guest:${clientKey}`;
}
async function requireAccount(ctx, clientKey) {
  // Account is optional: guests play without signing in.
  return;
}
var STORE_ITEMS = [
  { id: "card-skin-gold", name: "Premium card skin — সোনালি", price: 800, slot: "cardSkin", kind: "own" },
  { id: "voice-premium", name: "Premium voice effect", price: 600, slot: "voice", kind: "own" },
  { id: "avatar-frame-diamond", name: "Avatar frame — হীরা", price: 700, slot: "frame", kind: "own" },
  { id: "board-theme-neon", name: "Board theme — Neon", price: 650, slot: "board", kind: "own" },
  { id: "win-effect-fireworks", name: "Win effect — Fireworks", price: 500, slot: "winEffect", kind: "own" },
  { id: "name-color-gold", name: "নামের রঙ — সোনালি", price: 400, slot: "nameColor", kind: "own" },
  { id: "gif-pack-premium", name: "Premium GIF pack", price: 450, slot: "gifPack", kind: "own" },
  { id: "title-card-king", name: "Title — কার্ডের রাজা", price: 550, slot: "title", kind: "own" },
  { id: "sound-pack-premium", name: "Card sound pack", price: 350, slot: "sound", kind: "own" },
  { id: "emoji-pack-premium", name: "Premium emoji pack", price: 300, slot: "emojiPack", kind: "own" },
  { id: "profile-bg-galaxy", name: "Profile background — Galaxy", price: 600, slot: "profileBg", kind: "own" },
  { id: "tournament-ticket", name: "Tournament ticket", price: 200, slot: "ticket", kind: "use" },
  { id: "double-xp", name: "Double XP — 24 ঘণ্টা", price: 300, slot: "boost", kind: "use" },
  { id: "lucky-draw", name: "Lucky draw", price: 50, slot: "draw", kind: "use" },
  { id: "pet-dragon", name: "Pet — ছোট ড্রাগন", price: 900, slot: "pet", kind: "own" },
  { id: "season-pass", name: "Season pass — daily 300 XP", price: 1000, slot: "pass", kind: "own" },
  { id: "custom-card-design", name: "নিজের card design", price: 1000, slot: "cardSkin", kind: "own" },
  { id: "voice-taunt-pack", name: "Voice taunt pack", price: 500, slot: "taunt", kind: "own" },
  { id: "animated-avatar", name: "Animated avatar", price: 750, slot: "avatarAnim", kind: "own" },
  { id: "room-decoration", name: "Room decoration", price: 550, slot: "roomDeco", kind: "own" },
  { id: "plus4-effect-fire", name: "Special +4 effect — আগুন", price: 650, slot: "plus4", kind: "own" },
  { id: "vip-badge", name: "VIP badge", price: 1200, slot: "badge", kind: "own" },
  { id: "gift-pack", name: "Gift pack — বন্ধুকে gift", price: 250, slot: "gift", kind: "own" },
  { id: "mystery-box", name: "Mystery box", price: 300, slot: "box", kind: "use" }
];
var SUB_GROUPS = [
  ["card-skin", "Card skin", 42, 200, "cardSkin"],
  ["voice-fx", "Voice effect", 10, 150, "voice"],
  ["pet", "Pet", 42, 450, "pet"],
  ["frame", "Avatar frame", 10, 250, "frame"],
  ["board", "Board theme", 10, 400, "board"],
  ["win-fx", "Win effect", 8, 350, "winEffect"],
  ["name-color", "নামের রঙ", 10, 180, "nameColor"],
  ["gif-pack", "GIF pack", 36, 300, "gifPack"],
  ["title", "Title", 10, 220, "title"],
  ["sound-pack", "Sound pack", 8, 160, "sound"],
  ["emoji-pack", "Emoji pack", 48, 140, "emojiPack"],
  ["profile-bg", "Profile background", 24, 320, "profileBg"],
  ["taunt", "Voice taunt", 8, 120, "taunt"],
  ["anim-avatar", "Animated avatar", 8, 500, "avatarAnim"],
  ["room-deco", "Room decoration", 8, 380, "roomDeco"],
  ["plus4-fx", "+4 effect", 8, 420, "plus4"],
  ["vip", "VIP badge", 5, 1000, "badge"],
  ["gift", "Gift pack", 6, 150, "gift"],
  ["custom-card", "নিজের card design", 10, 500, "cardSkin"]
];
var PREMIUM_SKIN_PRICES = [15000, 14000, 12000, 11000, 1e4, 12000, 9000, 13000, 1e4, 8000, 11000, 14000];
for (const [prefix, name, count, base, slot] of SUB_GROUPS) {
  for (let i = 1;i <= count; i++) {
    STORE_ITEMS.push({
      id: `${prefix}-${String(i).padStart(2, "0")}`,
      name: `${name} ${i}`,
      price: prefix === "card-skin" && i > 30 ? PREMIUM_SKIN_PRICES[i - 31] : prefix === "card-skin" ? base + (i - 1) * 45 : base + (i - 1) * Math.round(base * 0.45),
      slot,
      kind: "own"
    });
  }
}
function xpDhakaDay(d) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Dhaka" }).format(d);
}
var DAILY_REWARDS = [
  { xp: 100, coins: 50, tickets: 0 },
  { xp: 150, coins: 75, tickets: 0 },
  { xp: 200, coins: 100, tickets: 0 },
  { xp: 250, coins: 150, tickets: 0 },
  { xp: 300, coins: 200, tickets: 1 },
  { xp: 400, coins: 300, tickets: 0 },
  { xp: 600, coins: 500, tickets: 2 }
];
function dailyRewardState(w) {
  const today = xpDhakaDay(new Date);
  const yesterday = xpDhakaDay(new Date(Date.now() - 86400000));
  const claimedToday = w.dailyClaimDay === today;
  const nextStreak = claimedToday ? Math.max(1, w.dailyStreak) : w.dailyClaimDay === yesterday ? w.dailyStreak % 7 + 1 : 1;
  return {
    today,
    claimedToday,
    streak: w.dailyStreak,
    nextStreak,
    reward: DAILY_REWARDS[nextStreak - 1]
  };
}
async function loadWallet(ctx, me) {
  const db = ctx.db();
  const row = (await db.select().from(playerWallet).where(eq(playerWallet.identityKey, me)).limit(1))[0];
  const stats = (await db.select().from(playerStats).where(eq(playerStats.identityKey, me)).limit(1))[0];
  const games = stats?.games ?? 0;
  const wins = stats?.wins ?? 0;
  const w = row ? {
    identityKey: me,
    balance: row.xpBalance,
    owned: JSON.parse(row.owned),
    equipped: JSON.parse(row.equipped),
    tickets: row.tickets,
    lastGames: row.lastGames,
    lastWins: row.lastWins,
    dailyClaimDay: row.dailyClaimDay,
    dailyStreak: row.dailyStreak ?? 0,
    redeemed: JSON.parse(row.redeemed || "[]"),
    coins: row.coins ?? 500,
    seasonXp: row.seasonXp ?? 0,
    doubleUntil: row.doubleUntil,
    granted: 0
  } : {
    identityKey: me,
    balance: 200,
    owned: [],
    equipped: {},
    tickets: 0,
    lastGames: 0,
    lastWins: 0,
    dailyClaimDay: null,
    dailyStreak: 0,
    redeemed: [],
    coins: 500,
    seasonXp: 0,
    doubleUntil: null,
    granted: 200
  };
  const newGames = Math.max(0, games - w.lastGames);
  const newWins = Math.max(0, wins - w.lastWins);
  if (newGames > 0 || newWins > 0) {
    let grant = newGames * 30 + newWins * 80;
    if (w.doubleUntil && w.doubleUntil.getTime() > Date.now())
      grant *= 2;
    w.balance += grant;
    w.coins += newGames * 20 + newWins * 50;
    w.seasonXp += newGames * 10 + newWins * 25;
    w.granted += grant;
    w.lastGames = games;
    w.lastWins = wins;
  }
  await saveWallet(ctx, w);
  return w;
}
async function saveWallet(ctx, w) {
  const db = ctx.db();
  const values = {
    identityKey: w.identityKey,
    xpBalance: w.balance,
    owned: JSON.stringify(w.owned),
    equipped: JSON.stringify(w.equipped),
    tickets: w.tickets,
    lastGames: w.lastGames,
    lastWins: w.lastWins,
    dailyClaimDay: w.dailyClaimDay,
    dailyStreak: w.dailyStreak,
    redeemed: JSON.stringify(w.redeemed),
    coins: w.coins,
    seasonXp: w.seasonXp,
    doubleUntil: w.doubleUntil,
    updatedAt: new Date
  };
  await db.insert(playerWallet).values(values).onConflictDoUpdate({
    target: playerWallet.identityKey,
    set: values
  });
}
function walletView(w) {
  return {
    balance: w.balance,
    owned: w.owned,
    equipped: w.equipped,
    tickets: w.tickets,
    dailyClaimed: dailyRewardState(w).claimedToday,
    dailyStreak: w.dailyStreak,
    dailyNextStreak: dailyRewardState(w).nextStreak,
    doubleActive: Boolean(w.doubleUntil && w.doubleUntil.getTime() > Date.now()),
    granted: w.granted,
    coins: w.coins,
    seasonXp: w.seasonXp,
    claimedTiers: w.redeemed.filter((r) => r.startsWith("tier:"))
  };
}
var AVATAR_KEY_RE = /^avatars\/[A-Za-z0-9._-]{8,100}$/;
async function validAvatarKey(ctx, key) {
  if (!key || !AVATAR_KEY_RE.test(key))
    return null;
  try {
    const head = await ctx.blobs.head(key);
    return head ? key : null;
  } catch {
    return null;
  }
}
async function avatarUrls(ctx, keys) {
  const unique = [...new Set(keys.filter((k) => !!k))];
  const map = new Map;
  await Promise.all(unique.map(async (key) => {
    try {
      map.set(key, await ctx.blobs.getUrl(key));
    } catch {}
  }));
  return map;
}
function shuffle(arr) {
  const a = [...arr];
  for (let i = a.length - 1;i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    const t = a[i];
    a[i] = a[j];
    a[j] = t;
  }
  return a;
}
function buildDeck(round, copies = 1) {
  const cards = [];
  let n = 0;
  const push = (c, v) => cards.push({ id: `${round}-${n++}`, c, v });
  for (let copy = 0;copy < copies; copy++) {
    for (const c of COLORS) {
      push(c, "0");
      for (let d = 1;d <= 9; d++) {
        push(c, String(d));
        push(c, String(d));
      }
      for (const v of ["S", "R", "D"]) {
        push(c, v);
        push(c, v);
      }
    }
    for (let i = 0;i < 4; i++)
      push("W", "W");
    for (let i = 0;i < 4; i++)
      push("W", "W4");
  }
  return shuffle(cards);
}
function cardPoints(card) {
  if (card.v === "W" || card.v === "W4")
    return 50;
  if (card.v === "S" || card.v === "R" || card.v === "D")
    return 20;
  return Number(card.v) || 0;
}
function cardLabel(card) {
  if (card.v === "W")
    return "Wild";
  if (card.v === "W4")
    return "Wild +4";
  const name = card.v === "S" ? "Skip" : card.v === "R" ? "Reverse" : card.v === "D" ? "+2" : card.v;
  return `${COLOR_BN[card.c]} ${name}`;
}
function topCard(state) {
  return state.discard[state.discard.length - 1] ?? null;
}
function canPlay(state, card, hand) {
  if (state.pendingDraw > 0) {
    if (!state.settings.stacking)
      return false;
    const top = topCard(state);
    const kind = state.pendingKind ?? (top && (top.v === "D" || top.v === "W4") ? top.v : null);
    return kind !== null && card.v === kind;
  }
  if (state.hasDrawn && state.drawnCardId && card.id !== state.drawnCardId)
    return false;
  if (card.v === "W4" && state.settings.wildFourStrict && hand?.some((c) => c.id !== card.id && c.c === state.currentColor))
    return false;
  if (card.c === "W")
    return true;
  if (card.c === state.currentColor)
    return true;
  const top = topCard(state);
  return top !== null && top.v === card.v;
}
function humanOnlyRoom(state) {
  return !state.players.some((p) => p.isBot);
}
function botControlled(state, p) {
  return p.isBot || p.left && !humanOnlyRoom(state);
}
function emit(state, kind, text, seat, card) {
  state.eventSeq += 1;
  state.lastEvent = { id: state.eventSeq, kind, text, seat, card, at: Date.now() };
  state.log.push({ id: state.eventSeq, text, kind, at: Date.now() });
  if (state.log.length > 40)
    state.log = state.log.slice(-40);
}
function setDeadline(state) {
  state.turnDeadline = state.settings.timerSec > 0 && state.phase === "playing" ? Date.now() + state.settings.timerSec * 1000 : null;
}
function unplacedSeats(state) {
  return state.players.map((p, seat) => ({ p, seat })).filter(({ p }) => p.place === null).map(({ seat }) => seat);
}
function seatAfter(state, from, steps) {
  const n = state.players.length;
  if (n === 0)
    return from;
  let seat = from;
  let remaining = steps;
  let guard = 0;
  while (remaining > 0 && guard++ < n * (steps + 2)) {
    seat = ((seat + state.direction) % n + n) % n;
    if (state.players[seat]?.place === null)
      remaining -= 1;
  }
  return seat;
}
function advance(state, steps) {
  state.turn = seatAfter(state, state.turn, steps);
  state.hasDrawn = false;
  state.drawnCardId = null;
  setDeadline(state);
}
function drawCards(state, player, count) {
  const drawn = [];
  for (let i = 0;i < count; i++) {
    if (state.deck.length === 0) {
      const top = state.discard.pop();
      state.deck = shuffle(state.discard);
      state.discard = top ? [top] : [];
    }
    const card = state.deck.pop();
    if (!card)
      break;
    player.hand.push(card);
    drawn.push(card);
  }
  return drawn;
}
var PLACE_BN = ["", "১ম", "২য়", "৩য়", "৪র্থ"];
function placePlayer(state, seat, awardPoints = true) {
  const player = state.players[seat];
  if (!player)
    return 0;
  if (player.place !== null)
    return player.place;
  const place = state.players.filter((p) => p.place !== null).length + 1;
  player.place = place;
  if (awardPoints) {
    let points = 0;
    state.players.forEach((p, i) => {
      if (i !== seat && p.place === null)
        points += p.hand.reduce((sum, c) => sum + cardPoints(c), 0);
    });
    player.roundPoints += points;
    player.score += points;
  }
  if (place === 1)
    player.wins += 1;
  return place;
}
function finishRound(state, forcedWinnerSeat) {
  if (forcedWinnerSeat !== undefined)
    placePlayer(state, forcedWinnerSeat);
  const remaining = unplacedSeats(state).sort((a, b) => {
    const handPoints = (seat) => (state.players[seat]?.hand ?? []).reduce((sum, c) => sum + cardPoints(c), 0);
    return handPoints(a) - handPoints(b);
  });
  for (const seat of remaining)
    placePlayer(state, seat, false);
  const winnerSeat = state.players.findIndex((p) => p.place === 1);
  const winner = winnerSeat >= 0 ? state.players[winnerSeat] : undefined;
  state.winnerSeat = winnerSeat >= 0 ? winnerSeat : null;
  state.roundScore = winner?.roundPoints ?? 0;
  state.phase = "finished";
  state.turnDeadline = null;
  state.pendingDraw = 0;
  state.pendingKind = null;
  if (!winner)
    return;
  if (state.settings.targetScore > 0) {
    const contenders = state.players.map((p, seat) => ({ p, seat })).filter(({ p }) => p.score >= state.settings.targetScore).sort((a, b) => b.p.score - a.p.score || (a.p.place ?? 99) - (b.p.place ?? 99));
    const champion = contenders[0];
    if (champion) {
      state.matchWinnerSeat = champion.seat;
      emit(state, "match-win", `${champion.p.name} পুরো ম্যাচ জিতেছে! (${champion.p.score} পয়েন্ট)`, champion.seat, null);
      return;
    }
  }
  if (state.players.length > 2) {
    const ranking = [...state.players].sort((a, b) => (a.place ?? 99) - (b.place ?? 99)).map((p) => `${PLACE_BN[p.place ?? 0] ?? p.place} ${p.name}`).join(" · ");
    emit(state, "win", `রাউন্ড শেষ! ${ranking}`, winnerSeat, null);
  } else {
    emit(state, "win", `${winner.name} জিতেছে! +${winner.roundPoints} পয়েন্ট`, winnerSeat, null);
  }
}
function applyPlay(state, seat, card, chosenColor, unoCalled) {
  const player = state.players[seat];
  if (!player)
    return;
  player.hand = player.hand.filter((c) => c.id !== card.id);
  if (state.tournament && (card.v === "D" || card.v === "W4")) {
    state.tournament.power ??= [0, 0];
    state.tournament.power[seat] = (state.tournament.power[seat] ?? 0) + 1;
  }
  state.discard.push(card);
  state.currentColor = card.c === "W" ? chosenColor ?? "R" : card.c;
  state.hasDrawn = false;
  state.drawnCardId = null;
  const colorNote = card.c === "W" ? ` → ${COLOR_BN[state.currentColor]}` : "";
  emit(state, "play", `${player.name} খেলল ${cardLabel(card)}${colorNote}`, seat, card);
  if (player.hand.length === 1) {
    const firstTimeThisRound = !player.unoSettled;
    player.unoSettled = true;
    if (!firstTimeThisRound && state.settings.unoPenaltyOnce) {} else if (player.unoArmed) {} else if (unoCalled) {
      emit(state, "uno", `${player.name}: UNO!`, seat, null);
    } else if (!state.settings.unoPenalty) {} else {
      drawCards(state, player, 2);
      emit(state, "uno-penalty", `${player.name} UNO বাটন চাপেনি! পেনাল্টি +২ কার্ড — এখন মোট ${player.hand.length} কার্ড`, seat, null);
    }
  }
  player.unoArmed = false;
  const nextSeat = seatAfter(state, seat, 1);
  if (player.hand.length === 0) {
    const stillPlaying = unplacedSeats(state).filter((s2) => s2 !== seat);
    if (stillPlaying.length <= 1) {
      if (card.v === "D" || card.v === "W4") {
        const victim = state.players[nextSeat];
        if (victim)
          drawCards(state, victim, state.pendingDraw + (card.v === "D" ? 2 : 4));
      }
      placePlayer(state, seat);
      finishRound(state);
      return;
    }
    const place = placePlayer(state, seat);
    emit(state, place === 1 ? "win" : "place", place === 1 ? `\uD83C\uDFC6 ${player.name} ১ম হয়েছে! +${player.roundPoints} পয়েন্ট — এখন শুধু দেখবে, বাকিরা ২য়/৩য়/৪র্থ-এর জন্য খেলবে` : `${player.name} ${PLACE_BN[place] ?? place} হয়েছে! +${player.roundPoints} পয়েন্ট — এখন শুধু দেখবে`, seat, null);
    switch (card.v) {
      case "S": {
        const skipped = state.players[nextSeat];
        emit(state, "skip", `⊘ ${skipped?.name ?? ""} বাদ পড়ল!`, nextSeat, null);
        advance(state, 2);
        break;
      }
      case "R":
        state.direction = state.direction === 1 ? -1 : 1;
        emit(state, "reverse", "⇄ দিক বদলে গেল!", seat, null);
        advance(state, 1);
        break;
      case "D":
        state.pendingDraw += 2;
        state.pendingKind = "D";
        advance(state, 1);
        break;
      case "W4":
        state.pendingDraw += 4;
        state.pendingKind = "W4";
        advance(state, 1);
        break;
      default:
        advance(state, 1);
    }
    return;
  }
  switch (card.v) {
    case "S": {
      const skipped = state.players[nextSeat];
      emit(state, "skip", `⊘ ${skipped?.name ?? ""} বাদ পড়ল!`, nextSeat, null);
      advance(state, 2);
      break;
    }
    case "R": {
      state.direction = state.direction === 1 ? -1 : 1;
      emit(state, "reverse", "⇄ দিক বদলে গেল!", seat, null);
      advance(state, unplacedSeats(state).length === 2 ? 2 : 1);
      break;
    }
    case "D":
      state.pendingDraw += 2;
      state.pendingKind = "D";
      advance(state, 1);
      break;
    case "W4":
      state.pendingDraw += 4;
      state.pendingKind = "W4";
      advance(state, 1);
      break;
    default:
      advance(state, 1);
  }
}
function applyDraw(state, seat) {
  const player = state.players[seat];
  if (!player)
    return;
  player.unoArmed = false;
  if (state.pendingDraw > 0) {
    const count = state.pendingDraw;
    state.pendingDraw = 0;
    state.pendingKind = null;
    drawCards(state, player, count);
    emit(state, "draw-penalty", `${player.name} ${count}টা কার্ড তুলল`, seat, null);
    advance(state, 1);
    return;
  }
  if (state.settings.drawUntilPlayable) {
    let count = 0;
    let card;
    while (count < 40) {
      const drawn = drawCards(state, player, 1);
      card = drawn[0];
      if (!card) {
        if (count === 0) {
          state.hasDrawn = true;
          state.drawnCardId = null;
        }
        break;
      }
      count += 1;
      state.hasDrawn = true;
      state.drawnCardId = card.id;
      if (canPlay(state, card, player.hand))
        break;
      card = undefined;
    }
    emit(state, "draw", count > 1 ? `${player.name} মিল খুঁজতে ${count}টা কার্ড তুলল` : `${player.name} কার্ড তুলল`, seat, null);
    setDeadline(state);
    return;
  }
  const drawn = drawCards(state, player, 1);
  const card = drawn[0];
  state.hasDrawn = true;
  state.drawnCardId = card?.id ?? null;
  emit(state, "draw", `${player.name} কার্ড তুলল`, seat, null);
  setDeadline(state);
}
function applyPass(state, seat) {
  const player = state.players[seat];
  if (player)
    emit(state, "pass", `${player.name} পাস দিল`, seat, null);
  advance(state, 1);
}
function settleLeftSeats(state) {
  if (state.phase !== "playing" || !humanOnlyRoom(state))
    return;
  const active = state.players.map((p, seat) => ({ p, seat })).filter(({ p }) => !p.left && p.place === null);
  if (active.length <= 1 && state.players.length > 1) {
    const last = active[0];
    if (last) {
      const place = placePlayer(state, last.seat);
      emit(state, "abandoned", place === 1 ? `বাকি সবাই মাঝপথে খেলা ছেড়ে গেছে (abandoned) — ${last.p.name} জিতেছে` : `বাকিরা মাঝপথে খেলা ছেড়ে গেছে (abandoned) — ${last.p.name} ${PLACE_BN[place] ?? place} হয়েছে`, last.seat, null);
    }
    finishRound(state);
    return;
  }
  let guard = 0;
  while (state.phase === "playing" && guard++ < 8) {
    const current = state.players[state.turn];
    if (!current?.left && current?.place === null)
      break;
    if (current?.place !== null && current?.place !== undefined) {
      advance(state, 1);
    } else if (state.pendingDraw > 0) {
      applyDraw(state, state.turn);
    } else {
      emit(state, "pass", `${current?.name ?? ""} নেই — চাল বাদ গেল`, state.turn, null);
      advance(state, 1);
    }
  }
}
function splicePlayer(state, seat) {
  state.players.splice(seat, 1);
  const shift = (idx) => idx === null || idx === seat ? null : idx > seat ? idx - 1 : idx;
  state.winnerSeat = shift(state.winnerSeat);
  state.matchWinnerSeat = shift(state.matchWinnerSeat);
  if (state.turn > seat)
    state.turn -= 1;
  if (state.turn >= state.players.length)
    state.turn = 0;
}
function applyTimeout(state) {
  const seat = state.turn;
  const player = state.players[seat];
  if (!player)
    return;
  if (botControlled(state, player)) {
    botMove(state);
  } else if (player.left) {
    settleLeftSeats(state);
  } else {
    emit(state, "timeout", `${player.name}-এর সময় শেষ!`, seat, null);
    if (state.pendingDraw > 0) {
      applyDraw(state, seat);
    } else if (state.hasDrawn) {
      applyPass(state, seat);
    } else {
      applyDraw(state, seat);
      if (state.phase === "playing" && state.turn === seat)
        applyPass(state, seat);
    }
  }
}
function bestColor(player) {
  const counts = { R: 0, Y: 0, G: 0, B: 0 };
  for (const c of player.hand)
    if (c.c !== "W")
      counts[c.c] += 1;
  return COLORS.reduce((a, b) => counts[b] > counts[a] ? b : a, "R");
}
function botMove(state) {
  const seat = state.turn;
  const player = state.players[seat];
  if (!player || state.phase !== "playing" || player.place !== null)
    return;
  const level = state.settings.botLevel;
  const playable = player.hand.filter((c) => canPlay(state, c, player.hand));
  const nextSeat = seatAfter(state, seat, 1);
  const next = state.players[nextSeat];
  const nextDanger = next !== undefined && next.hand.length <= 2;
  const playChosen = (card) => {
    const uno = level >= 3 ? true : Math.random() < (level <= 1 ? 0.65 : 0.92);
    applyPlay(state, seat, card, card.c === "W" ? bestColor(player) : null, uno);
  };
  if (state.pendingDraw > 0) {
    if (playable.length > 0 && (state.settings.forcePlay || Math.random() < (level <= 1 ? 0.45 : level >= 3 ? 1 : 0.85))) {
      const card = playable.sort((a, b) => cardPoints(a) - cardPoints(b))[0];
      if (card)
        return playChosen(card);
    }
    return applyDraw(state, seat);
  }
  if (playable.length === 0) {
    if (state.hasDrawn)
      return applyPass(state, seat);
    applyDraw(state, seat);
    const drawn = player.hand.find((c) => c.id === state.drawnCardId);
    if (drawn && canPlay(state, drawn, player.hand) && state.phase === "playing" && state.turn === seat) {
      return playChosen(drawn);
    }
    if (state.phase === "playing" && state.turn === seat)
      applyPass(state, seat);
    return;
  }
  if (level <= 1) {
    const card = playable[Math.floor(Math.random() * playable.length)];
    if (card)
      return playChosen(card);
    return;
  }
  const scored = playable.map((card) => {
    let score = cardPoints(card);
    if (card.v === "W")
      score -= 30;
    if (card.v === "W4")
      score -= nextDanger ? -40 : 45;
    if ((card.v === "S" || card.v === "D" || card.v === "R") && nextDanger)
      score += 40;
    if (card.c !== "W" && card.c === state.currentColor)
      score += 5;
    score += Math.random() * 8;
    return { card, score };
  });
  scored.sort((a, b) => b.score - a.score);
  const chosen = scored[0]?.card;
  if (chosen)
    playChosen(chosen);
}
function startRound(state) {
  if (state.matchWinnerSeat !== null) {
    for (const p of state.players)
      p.score = 0;
    state.matchWinnerSeat = null;
  }
  state.round += 1;
  state.rematchVotes = [];
  state.phase = "playing";
  state.winnerSeat = null;
  state.roundScore = 0;
  state.pendingDraw = 0;
  state.pendingKind = null;
  state.direction = 1;
  state.hasDrawn = false;
  state.drawnCardId = null;
  state.deck = buildDeck(state.round, state.players.length * state.settings.cardsPerPlayer > 80 ? 2 : 1);
  state.discard = [];
  for (const p of state.players) {
    p.hand = [];
    p.left = p.left && !p.isBot ? p.left : false;
    p.unoArmed = false;
    p.unoSettled = false;
    p.shareHandWithPlaced = false;
    p.place = null;
    p.roundPoints = 0;
  }
  for (let i = 0;i < state.settings.cardsPerPlayer; i++) {
    for (const p of state.players) {
      const card = state.deck.pop();
      if (card)
        p.hand.push(card);
    }
  }
  let starter;
  const skipped = [];
  while (state.deck.length > 0) {
    const card = state.deck.pop();
    if (!card)
      break;
    if (/^[0-9]$/.test(card.v)) {
      starter = card;
      break;
    }
    skipped.push(card);
  }
  state.deck = shuffle([...state.deck, ...skipped]);
  if (starter) {
    state.discard.push(starter);
    state.currentColor = starter.c;
  }
  const activeSeats = state.players.map((p, seat) => ({ p, seat })).filter(({ p }) => p.isBot || !p.left).map(({ seat }) => seat);
  state.turn = activeSeats[Math.floor(Math.random() * activeSeats.length)] ?? Math.floor(Math.random() * state.players.length);
  setDeadline(state);
  const first = state.players[state.turn];
  emit(state, "start", `রাউন্ড ${state.round} শুরু! প্রথম চাল ${first?.name ?? ""}-এর`, state.turn, starter ?? null);
}
function newState(settings) {
  return {
    phase: "lobby",
    settings,
    players: [],
    spectators: [],
    deck: [],
    discard: [],
    currentColor: "R",
    turn: 0,
    direction: 1,
    pendingDraw: 0,
    pendingKind: null,
    hasDrawn: false,
    drawnCardId: null,
    winnerSeat: null,
    roundScore: 0,
    round: 0,
    turnDeadline: null,
    eventSeq: 0,
    lastEvent: null,
    log: [],
    statsRecordedRound: 0,
    matchWinnerSeat: null,
    chatSeq: 0,
    tournament: null,
    tournamentRecorded: false,
    rematchVotes: [],
    removedKeys: []
  };
}
async function loadRoom(ctx, code) {
  const db = ctx.db();
  const rows = await db.select().from(rooms).where(eq(rooms.code, code.toUpperCase())).limit(1);
  const row = rows[0];
  if (!row)
    throw new Error("রুম পাওয়া যায়নি — কোডটা ঠিক আছে তো?");
  const state = JSON.parse(row.state);
  state.phase ??= "lobby";
  state.players = Array.isArray(state.players) ? state.players : [];
  state.spectators = Array.isArray(state.spectators) ? state.spectators : [];
  state.deck = Array.isArray(state.deck) ? state.deck : [];
  state.discard = Array.isArray(state.discard) ? state.discard : [];
  state.log = Array.isArray(state.log) ? state.log : [];
  state.currentColor ??= "R";
  state.turn = Number.isInteger(state.turn) ? state.turn : 0;
  state.direction = state.direction === -1 ? -1 : 1;
  state.pendingDraw = typeof state.pendingDraw === "number" ? state.pendingDraw : 0;
  state.hasDrawn ??= false;
  state.drawnCardId ??= null;
  state.winnerSeat ??= null;
  state.roundScore = typeof state.roundScore === "number" ? state.roundScore : 0;
  state.round = typeof state.round === "number" ? state.round : 0;
  state.turnDeadline ??= null;
  state.eventSeq = typeof state.eventSeq === "number" ? state.eventSeq : 0;
  state.lastEvent ??= null;
  state.statsRecordedRound = typeof state.statsRecordedRound === "number" ? state.statsRecordedRound : 0;
  state.settings = Object.assign({
    cardsPerPlayer: 8,
    maxPlayers: 4,
    timerSec: 0,
    stacking: true,
    isPublic: false,
    drawUntilPlayable: false,
    unoPenalty: true,
    unoPenaltyOnce: true,
    forcePlay: false,
    wildFourStrict: false,
    botLevel: 2,
    targetScore: 0
  }, state.settings);
  const legacy = state;
  delete state.settings.sevenZero;
  delete state.settings.jumpIn;
  if (legacy.pendingSwapSeat != null && state.phase === "playing" && state.players.length > 1) {
    const n = state.players.length;
    state.turn = ((legacy.pendingSwapSeat + state.direction) % n + n) % n;
    state.hasDrawn = false;
    state.drawnCardId = null;
    setDeadline(state);
  }
  delete legacy.pendingSwapSeat;
  state.pendingKind ??= null;
  if (state.pendingDraw > 0 && !state.pendingKind) {
    const top = topCard(state);
    if (top && (top.v === "D" || top.v === "W4"))
      state.pendingKind = top.v;
  }
  state.matchWinnerSeat ??= null;
  state.tournament ??= null;
  state.tournamentRecorded ??= false;
  state.removedKeys = Array.isArray(state.removedKeys) ? state.removedKeys : [];
  state.rematchVotes = Array.isArray(state.rematchVotes) ? state.rematchVotes : [];
  state.chatSeq ??= state.eventSeq;
  for (const p of state.players) {
    p.hand = Array.isArray(p.hand) ? p.hand : [];
    p.isBot ??= false;
    p.left ??= false;
    p.score = typeof p.score === "number" ? p.score : 0;
    p.wins = typeof p.wins === "number" ? p.wins : 0;
    p.unoArmed ??= false;
    p.unoSettled ??= false;
    p.shareHandWithPlaced ??= false;
    p.place = typeof p.place === "number" ? p.place : null;
    p.roundPoints = typeof p.roundPoints === "number" ? p.roundPoints : 0;
    p.avatarKey ??= null;
  }
  for (const s of state.spectators)
    s.avatarKey ??= null;
  return { row, state };
}
var CONFLICT_MSG = "আরেকজন একই সময়ে চাল দিয়েছে — স্ক্রিন আপডেট হচ্ছে, আবার চেষ্টা করো";
async function saveRoom(ctx, row, state) {
  const db = ctx.db();
  const statsDue = state.phase === "finished" && state.statsRecordedRound !== state.round;
  if (statsDue)
    state.statsRecordedRound = state.round;
  const tournamentDue = state.phase === "finished" && !!state.tournament && !state.tournamentRecorded && state.winnerSeat !== null;
  if (tournamentDue)
    state.tournamentRecorded = true;
  const nextState = JSON.stringify(state);
  const updated = await db.update(rooms).set({
    state: nextState,
    phase: state.phase,
    isPublic: state.settings.isPublic ? 1 : 0,
    updatedAt: new Date
  }).where(and(eq(rooms.id, row.id), eq(rooms.state, row.state))).returning({ id: rooms.id });
  if (updated.length === 0)
    throw new Error(CONFLICT_MSG);
  row.state = nextState;
  row.phase = state.phase;
  if (statsDue) {
    try {
      await recordStats(ctx, state);
    } catch {}
  }
  if (tournamentDue) {
    try {
      await recordTournamentWinner(ctx, state);
    } catch {}
  }
  ctx.invalidateQueries();
}
async function bumpPlayerStats(ctx, player, delta) {
  const db = ctx.db();
  await db.insert(playerStats).values({
    identityKey: player.key,
    name: player.name,
    avatar: player.avatar,
    avatarKey: player.avatarKey ?? null,
    wins: delta.wins,
    games: delta.games,
    abandoned: delta.abandoned,
    points: delta.points,
    updatedAt: new Date
  }).onConflictDoUpdate({
    target: playerStats.identityKey,
    set: {
      name: player.name,
      avatar: player.avatar,
      ...player.avatarKey ? { avatarKey: player.avatarKey } : {},
      wins: sql`${playerStats.wins} + ${delta.wins}`,
      games: sql`${playerStats.games} + ${delta.games}`,
      abandoned: sql`${playerStats.abandoned} + ${delta.abandoned}`,
      points: sql`${playerStats.points} + ${delta.points}`,
      updatedAt: new Date
    }
  });
}
async function recordStats(ctx, state) {
  for (const [seat, p] of state.players.entries()) {
    if (p.isBot)
      continue;
    await bumpPlayerStats(ctx, p, {
      wins: seat === state.winnerSeat ? 1 : 0,
      games: 1,
      abandoned: p.left && seat !== state.winnerSeat ? 1 : 0,
      points: p.roundPoints ?? 0
    });
    await recordDaily(ctx, p, {
      wins: seat === state.winnerSeat ? 1 : 0,
      games: 1,
      points: p.roundPoints ?? 0
    });
  }
}
async function recordAbandoned(ctx, player) {
  await bumpPlayerStats(ctx, player, {
    wins: 0,
    games: 1,
    abandoned: 1,
    points: 0
  });
  await recordDaily(ctx, player, { wins: 0, games: 1, points: 0 });
}
function rematchInfo(state, me) {
  const humans = state.players.map((pl, seat) => ({ pl, seat })).filter(({ pl }) => !pl.isBot && !pl.left);
  const votes = (state.rematchVotes ?? []).filter((seat) => humans.some((h) => h.seat === seat));
  const mySeat = state.players.findIndex((pl) => pl.key === me);
  return {
    votes,
    needed: humans.length === 0 ? 1 : Math.floor(humans.length / 2) + 1,
    humanCount: humans.length,
    myVote: votes.includes(mySeat)
  };
}
function dhakaDay(at = new Date) {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Dhaka",
    year: "numeric",
    month: "2-digit",
    day: "2-digit"
  }).format(at);
}
async function recordDaily(ctx, player, delta) {
  const db = ctx.db();
  const day = dhakaDay();
  await db.insert(dailyStats).values({
    identityKey: player.key,
    day,
    name: player.name,
    avatar: player.avatar,
    avatarKey: player.avatarKey ?? null,
    wins: delta.wins,
    games: delta.games,
    points: delta.points,
    updatedAt: new Date
  }).onConflictDoUpdate({
    target: [dailyStats.identityKey, dailyStats.day],
    set: {
      name: player.name,
      avatar: player.avatar,
      ...player.avatarKey ? { avatarKey: player.avatarKey } : {},
      wins: sql`${dailyStats.wins} + ${delta.wins}`,
      games: sql`${dailyStats.games} + ${delta.games}`,
      points: sql`${dailyStats.points} + ${delta.points}`,
      updatedAt: new Date
    }
  });
}
var cardSchema = object({ id: string2(), c: string2(), v: string2() });
var settingsSchema = object({
  cardsPerPlayer: number2(),
  maxPlayers: number2(),
  timerSec: number2(),
  stacking: boolean2(),
  isPublic: boolean2(),
  drawUntilPlayable: boolean2(),
  unoPenalty: boolean2(),
  unoPenaltyOnce: boolean2(),
  forcePlay: boolean2(),
  wildFourStrict: boolean2(),
  botLevel: number2(),
  targetScore: number2()
});
var roomViewSchema = object({
  code: string2(),
  phase: _enum(["lobby", "playing", "finished"]),
  settings: settingsSchema,
  isHost: boolean2(),
  role: _enum(["player", "spectator", "none"]),
  mySeat: number2(),
  voiceSeat: number2(),
  players: array(object({
    seat: number2(),
    name: string2(),
    avatar: string2(),
    avatarUrl: string2().nullable(),
    isBot: boolean2(),
    left: boolean2(),
    handCount: number2(),
    score: number2(),
    wins: number2(),
    isMe: boolean2(),
    isHost: boolean2(),
    isTurn: boolean2(),
    unoArmed: boolean2(),
    place: number2().nullable(),
    roundPoints: number2(),
    shareHand: boolean2(),
    netSlow: boolean2(),
    visibleHand: array(cardSchema).nullable(),
    level: number2(),
    stats: publicStatsSchema.nullable(),
    publicId: string2().nullable(),
    relation: _enum(["me", "bot", "friend", "pending_out", "pending_in", "none"])
  })),
  voice: array(object({ seat: number2(), muted: boolean2(), listenOnly: boolean2() })),
  tournament: object({ code: string2(), matchId: string2() }).nullable(),
  waitingForOpponent: boolean2(),
  myUnoArmed: boolean2(),
  myUnoSettled: boolean2(),
  spectators: array(object({
    name: string2(),
    avatar: string2(),
    avatarUrl: string2().nullable(),
    isMe: boolean2(),
    netSlow: boolean2()
  })),
  myHand: array(cardSchema),
  playableIds: array(string2()),
  topCard: cardSchema.nullable(),
  currentColor: string2(),
  deckCount: number2(),
  pendingDraw: number2(),
  pendingKind: _enum(["D", "W4"]).nullable(),
  direction: number2(),
  turnSeat: number2(),
  hasDrawn: boolean2(),
  drawnCardId: string2().nullable(),
  winnerSeat: number2().nullable(),
  matchWinnerSeat: number2().nullable(),
  rematch: object({
    votes: array(number2()),
    needed: number2(),
    humanCount: number2(),
    myVote: boolean2()
  }),
  roundScore: number2(),
  round: number2(),
  turnDeadline: number2().nullable(),
  serverNow: number2(),
  eventSeq: number2(),
  lastEvent: object({
    id: number2(),
    kind: string2(),
    text: string2(),
    seat: number2(),
    card: cardSchema.nullable(),
    at: number2()
  }).nullable(),
  log: array(object({ id: number2(), text: string2(), kind: string2(), at: number2() })),
  messages: array(object({
    id: number2(),
    name: string2(),
    avatar: string2(),
    avatarUrl: string2().nullable(),
    text: string2(),
    kind: string2(),
    mine: boolean2(),
    at: number2(),
    audioUrl: string2().nullable(),
    durationSec: number2().nullable(),
    voiceEffect: _enum(VOICE_EFFECTS).nullable(),
    fromSpectator: boolean2(),
    senderSeat: number2()
  }))
});
function voiceSeatFor(state, me) {
  const seat = state.players.findIndex((p) => p.key === me);
  if (seat >= 0)
    return seat;
  const spec = state.spectators.findIndex((s) => s.key === me);
  return spec >= 0 ? 100 + spec : -1;
}
async function roomView(ctx, row, state, me) {
  const db = ctx.db();
  const mySeat = state.players.findIndex((p) => p.key === me);
  const mePlayer = mySeat >= 0 ? state.players[mySeat] : undefined;
  const isSpectator = state.spectators.some((s) => s.key === me);
  const myTurn = state.phase === "playing" && mySeat === state.turn;
  const callerPlaced = state.phase === "playing" && !!mePlayer && (mePlayer.place ?? null) !== null;
  const humanKeys = [
    ...state.players.filter((p) => !p.isBot).map((p) => p.key),
    ...state.spectators.map((s) => s.key)
  ];
  const [chatMsgs, reactionMsgs, statRows, profileRows, relationByKey, voiceRows] = await Promise.all([
    db.select().from(messages).where(and(eq(messages.roomId, row.id), ne(messages.kind, "system"), ne(messages.kind, "reaction"))).orderBy(desc(messages.id)).limit(60),
    db.select().from(messages).where(and(eq(messages.roomId, row.id), eq(messages.kind, "reaction"))).orderBy(desc(messages.id)).limit(20),
    humanKeys.length ? db.select().from(playerStats).where(inArray(playerStats.identityKey, humanKeys)) : Promise.resolve([]),
    humanKeys.length ? db.select().from(playerProfiles).where(inArray(playerProfiles.identityKey, humanKeys)) : Promise.resolve([]),
    relationsFor(ctx, me, humanKeys),
    db.select({
      fromSeat: voiceSignals.fromSeat,
      kind: voiceSignals.kind,
      payload: voiceSignals.payload
    }).from(voiceSignals).where(and(eq(voiceSignals.roomCode, row.code), inArray(voiceSignals.kind, ["presence", "leave"]), gt(voiceSignals.createdAt, new Date(Date.now() - 95000)))).orderBy(desc(voiceSignals.id)).limit(200)
  ]);
  const msgs = [...chatMsgs, ...reactionMsgs].sort((a, b) => b.id - a.id);
  const voiceMeta = new Map;
  for (const m of msgs) {
    if (m.kind !== "voice")
      continue;
    try {
      const parsed = JSON.parse(m.text);
      if (typeof parsed.k === "string" && /^voice\/[A-Za-z0-9._-]{8,100}$/.test(parsed.k))
        voiceMeta.set(m.id, {
          key: parsed.k,
          durationSec: typeof parsed.d === "number" ? parsed.d : 0,
          effect: VOICE_EFFECTS.includes(parsed.e) ? parsed.e : "normal"
        });
    } catch {}
  }
  const urls = await avatarUrls(ctx, [
    ...state.players.map((p) => p.avatarKey),
    ...state.spectators.map((s) => s.avatarKey),
    ...msgs.map((m) => m.avatarKey),
    ...[...voiceMeta.values()].map((v) => v.key)
  ]);
  const urlFor = (key) => key ? urls.get(key) ?? null : null;
  const statsByKey = new Map(statRows.map((r) => [r.identityKey, publicStats(r)]));
  const publicIdByKey = new Map(profileRows.map((r) => [r.identityKey, r.publicId]));
  const netSlowByKey = new Map(profileRows.map((r) => [
    r.identityKey,
    !!r.netSlow && !!r.netAt && Date.now() - r.netAt.getTime() < 20000
  ]));
  const voiceBySeat = new Map;
  const voiceSeenSeats = new Set;
  for (const r of voiceRows) {
    if (r.kind !== "presence" && r.kind !== "leave")
      continue;
    if (voiceSeenSeats.has(r.fromSeat))
      continue;
    voiceSeenSeats.add(r.fromSeat);
    const seatExists = r.fromSeat >= 100 ? !!state.spectators[r.fromSeat - 100] : !!state.players[r.fromSeat] && !state.players[r.fromSeat]?.isBot;
    if (r.kind === "presence" && seatExists) {
      let muted = false;
      let listenOnly = false;
      try {
        const parsed = JSON.parse(r.payload);
        muted = !!parsed.muted;
        listenOnly = !!parsed.listenOnly;
      } catch {}
      voiceBySeat.set(r.fromSeat, { seat: r.fromSeat, muted, listenOnly });
    }
  }
  return {
    code: row.code,
    phase: state.phase,
    settings: state.settings,
    isHost: row.hostKey === me,
    role: mySeat >= 0 ? "player" : isSpectator ? "spectator" : "none",
    mySeat,
    voiceSeat: voiceSeatFor(state, me),
    players: state.players.map((p, seat) => ({
      seat,
      name: p.name,
      avatar: p.avatar,
      avatarUrl: urlFor(p.avatarKey),
      isBot: p.isBot,
      left: p.left,
      handCount: p.hand.length,
      score: p.score,
      wins: p.wins,
      isMe: p.key === me,
      isHost: p.key === row.hostKey,
      isTurn: state.phase === "playing" && state.turn === seat,
      unoArmed: p.unoArmed ?? false,
      place: p.place ?? null,
      roundPoints: p.roundPoints ?? 0,
      shareHand: !!p.shareHandWithPlaced,
      netSlow: !p.isBot && !!netSlowByKey.get(p.key),
      visibleHand: callerPlaced && p.key !== me && (p.place ?? null) === null && (p.isBot || !!p.shareHandWithPlaced) ? p.hand : null,
      level: p.isBot ? 0 : statsByKey.get(p.key)?.level.level ?? 1,
      stats: p.isBot ? null : statsByKey.get(p.key) ?? publicStats(undefined),
      publicId: p.isBot ? null : publicIdByKey.get(p.key) ?? null,
      relation: p.isBot ? "bot" : p.key === me ? "me" : relationByKey.get(p.key) ?? "none"
    })),
    voice: [...voiceBySeat.values()].sort((a, b) => a.seat - b.seat),
    tournament: state.tournament ? { code: state.tournament.code, matchId: state.tournament.matchId } : null,
    waitingForOpponent: state.phase === "playing" && !!state.tournament?.entered && !state.tournament.entered.every(Boolean),
    myUnoArmed: mePlayer?.unoArmed ?? false,
    myUnoSettled: mePlayer?.unoSettled ?? false,
    spectators: state.spectators.map((s) => ({
      name: s.name,
      avatar: s.avatar,
      avatarUrl: urlFor(s.avatarKey),
      isMe: s.key === me,
      netSlow: !!netSlowByKey.get(s.key)
    })),
    myHand: mePlayer ? mePlayer.hand : [],
    playableIds: mePlayer && myTurn ? mePlayer.hand.filter((c) => canPlay(state, c, mePlayer.hand)).map((c) => c.id) : [],
    topCard: topCard(state),
    currentColor: state.currentColor,
    deckCount: state.deck.length,
    pendingDraw: state.pendingDraw,
    pendingKind: state.pendingKind ?? null,
    direction: state.direction,
    turnSeat: state.turn,
    hasDrawn: myTurn ? state.hasDrawn : false,
    drawnCardId: myTurn ? state.drawnCardId : null,
    winnerSeat: state.winnerSeat,
    matchWinnerSeat: state.matchWinnerSeat,
    rematch: rematchInfo(state, me),
    roundScore: state.roundScore,
    round: state.round,
    turnDeadline: state.turnDeadline,
    serverNow: Date.now(),
    eventSeq: state.eventSeq,
    lastEvent: state.lastEvent,
    log: state.log.slice(-25),
    messages: msgs.reverse().map((m) => ({
      id: m.id,
      name: m.name,
      avatar: m.avatar,
      avatarUrl: urlFor(m.avatarKey),
      text: m.kind === "voice" ? "ভয়েস মেসেজ" : m.text,
      kind: m.kind,
      mine: m.senderKey === me,
      at: m.createdAt.getTime(),
      audioUrl: voiceMeta.has(m.id) ? urlFor(voiceMeta.get(m.id)?.key) : null,
      durationSec: voiceMeta.get(m.id)?.durationSec ?? null,
      voiceEffect: m.kind === "voice" ? voiceMeta.get(m.id)?.effect ?? "normal" : null,
      fromSpectator: state.spectators.some((s) => s.key === m.senderKey),
      senderSeat: (() => {
        const seat = state.players.findIndex((p) => p.key === m.senderKey);
        if (seat >= 0)
          return seat;
        const spec = state.spectators.findIndex((s) => s.key === m.senderKey);
        return spec >= 0 ? 100 + spec : -1;
      })()
    }))
  };
}
var clientKey = string2().min(8).max(80);
var codeInput = string2().trim().min(4).max(8);
var nameInput = string2().trim().min(1).max(24);
var avatarInput = string2().min(1).max(8);
var avatarKeyInput = string2().max(120).nullable().optional();
var settingsInput = object({
  cardsPerPlayer: union2([
    literal(7),
    literal(8),
    literal(10),
    literal(15),
    literal(20),
    literal(25)
  ]),
  maxPlayers: number2().int().min(2).max(4),
  timerSec: union2([literal(0), literal(15), literal(30), literal(60)]),
  stacking: boolean2(),
  isPublic: boolean2(),
  drawUntilPlayable: boolean2().default(false),
  unoPenalty: boolean2().default(true),
  unoPenaltyOnce: boolean2().default(true),
  forcePlay: boolean2().default(false),
  wildFourStrict: boolean2().default(false),
  botLevel: number2().int().min(1).max(3).default(2),
  targetScore: union2([literal(0), literal(100), literal(200), literal(500)]).default(0)
});
function makeCode() {
  const chars = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
  let code = "";
  for (let i = 0;i < 6; i++)
    code += chars[Math.floor(Math.random() * chars.length)];
  return code;
}
function addBot(state) {
  const used = new Set(state.players.map((p) => p.name));
  const idx = BOT_NAMES.findIndex((n) => !used.has(n));
  const i = idx >= 0 ? idx : state.players.length;
  state.players.push({
    key: `bot:${Math.random().toString(36).slice(2, 10)}`,
    name: BOT_NAMES[i % BOT_NAMES.length],
    avatar: BOT_AVATARS[i % BOT_AVATARS.length],
    avatarKey: null,
    isBot: true,
    left: false,
    hand: [],
    score: 0,
    wins: 0,
    unoArmed: false,
    unoSettled: false,
    shareHandWithPlaced: false,
    place: null,
    roundPoints: 0
  });
}
function requireHost(row, me) {
  if (row.hostKey !== me)
    throw new Error("শুধু হোস্ট এটা করতে পারবে");
}
function requireTurn(state, me) {
  if (state.phase !== "playing")
    throw new Error("খেলা চলছে না");
  const seat = state.players.findIndex((p) => p.key === me);
  if (seat < 0)
    throw new Error("তুমি এই রুমের খেলোয়াড় না");
  if (state.players[seat]?.left)
    throw new Error("তুমি খেলা ছেড়ে গিয়েছিলে — আগে আবার খেলায় ফিরো");
  if (seat !== state.turn)
    throw new Error("এখন তোমার চাল না");
  return seat;
}
var TOURNAMENT_BONUS_POINTS = 100;
function tournamentRounds(size) {
  if (size <= 2)
    return 1;
  if (size === 3)
    return 2;
  return Math.log2(size);
}
function buildMatches(size, entrants) {
  const matches = [];
  let slot = 0;
  for (let a = 0;a < size; a++) {
    for (let b = a + 1;b < size; b++) {
      matches.push({
        id: `r0m${slot}`,
        round: 0,
        slot: slot++,
        a,
        b,
        winner: null,
        roomCode: null,
        status: "ready",
        winsA: 0,
        winsB: 0,
        stage: 0
      });
    }
  }
  return matches;
}
function pointRules(t) {
  const r = t.pointRules;
  const num = (v, fallback) => typeof v === "number" && v >= 0 ? v : fallback;
  const gameWin = num(r?.gameWin, 10) || 10;
  return {
    gameWin,
    seriesWin: num(r?.seriesWin, 15),
    championBonus: num(r?.championBonus, TOURNAMENT_BONUS_POINTS),
    streak2: num(r?.streak2, 5),
    streak3: num(r?.streak3, 10),
    comeback: num(r?.comeback, 10),
    sweep: num(r?.sweep, 10),
    mvp: num(r?.mvp, 10),
    place2: num(r?.place2, Math.round(gameWin / 2)),
    place3: num(r?.place3, Math.round(gameWin / 5)),
    place4: num(r?.place4, 0)
  };
}
function tournamentStandings(t, stage) {
  const rules = pointRules(t);
  const rows = t.entrants.map((_, index) => ({
    index,
    gameWins: 0,
    seriesWins: 0,
    points: 0,
    gamePoints: 0,
    doubleBonus: 0,
    streakBonus: 0,
    comebackBonus: 0,
    seriesBonus: 0,
    sweepBonus: 0,
    mvpBonus: 0,
    powerCards: 0,
    bestStreak: 0
  }));
  const bestOf = t.bestOf || 1;
  for (const m of t.matches) {
    if (stage !== undefined && (m.stage ?? 0) !== stage)
      continue;
    if (t.format === "ffa") {
      const placements = Array.isArray(m.placements) ? m.placements : [];
      const placePoints = [
        rules.gameWin,
        rules.place2,
        rules.place3,
        rules.place4
      ];
      placements.forEach((places, gameIndex) => {
        places.forEach((entrant, placeIndex) => {
          const row = rows[entrant];
          if (!row)
            return;
          row.gamePoints += placePoints[placeIndex] ?? 0;
          if (placeIndex === 0) {
            row.gameWins += 1;
            if (gameIndex === bestOf - 1)
              row.doubleBonus += rules.gameWin;
          }
        });
      });
      let runWinner = -1;
      let runLength = 0;
      for (const winner of m.history ?? []) {
        const row = rows[winner];
        if (!row)
          continue;
        runLength = winner === runWinner ? runLength + 1 : 1;
        runWinner = winner;
        row.bestStreak = Math.max(row.bestStreak, runLength);
        if (runLength === 2)
          row.streakBonus += rules.streak2;
        else if (runLength >= 3)
          row.streakBonus += rules.streak3;
      }
      (m.powerAll ?? []).forEach((count, entrant) => {
        const row = rows[entrant];
        if (row)
          row.powerCards += count;
      });
      continue;
    }
    const rowA = m.a !== null ? rows[m.a] : undefined;
    const rowB = m.b !== null ? rows[m.b] : undefined;
    if (rowA) {
      rowA.gameWins += m.winsA;
      rowA.powerCards += m.powerA ?? 0;
    }
    if (rowB) {
      rowB.gameWins += m.winsB;
      rowB.powerCards += m.powerB ?? 0;
    }
    const history = Array.isArray(m.history) ? m.history : [];
    if (history.length > 0) {
      let runWinner = -1;
      let runLength = 0;
      history.forEach((winner, gameIndex) => {
        const row = rows[winner];
        if (!row)
          return;
        row.gamePoints += rules.gameWin;
        if (gameIndex === bestOf - 1)
          row.doubleBonus += rules.gameWin;
        runLength = winner === runWinner ? runLength + 1 : 1;
        runWinner = winner;
        row.bestStreak = Math.max(row.bestStreak, runLength);
        if (runLength === 2)
          row.streakBonus += rules.streak2;
        else if (runLength >= 3)
          row.streakBonus += rules.streak3;
      });
    }
    const historyWinsA = history.filter((w) => w === m.a).length;
    const historyWinsB = history.filter((w) => w === m.b).length;
    if (rowA)
      rowA.gamePoints += Math.max(0, m.winsA - historyWinsA) * rules.gameWin;
    if (rowB)
      rowB.gamePoints += Math.max(0, m.winsB - historyWinsB) * rules.gameWin;
    const rowW = m.status === "done" && m.winner !== null ? rows[m.winner] : undefined;
    if (rowW && m.winner !== null) {
      rowW.seriesWins += 1;
      rowW.seriesBonus += rules.seriesWin;
      const loserWins = m.winner === m.a ? m.winsB : m.winsA;
      if (loserWins === 0 && m.winsA + m.winsB > 1)
        rowW.sweepBonus += rules.sweep;
      let winsW = 0;
      let winsL = 0;
      let trailed = false;
      for (const winner of history) {
        if (winner === m.winner)
          winsW += 1;
        else
          winsL += 1;
        if (winsL > winsW)
          trailed = true;
      }
      if (trailed)
        rowW.comebackBonus += rules.comeback;
    }
  }
  const maxPower = Math.max(0, ...rows.map((r) => r.powerCards));
  if (maxPower >= 3) {
    for (const r of rows)
      if (r.powerCards === maxPower)
        r.mvpBonus += rules.mvp;
  }
  for (const r of rows) {
    r.points = r.gamePoints + r.doubleBonus + r.streakBonus + r.comebackBonus + r.seriesBonus + r.sweepBonus + r.mvpBonus;
  }
  return rows;
}
function rankedStandings(t, stage) {
  return tournamentStandings(t, stage).sort((x, y) => y.points - x.points || y.seriesWins - x.seriesWins || y.gameWins - x.gameWins || x.index - y.index);
}
function advanceBracket(t) {
  if (t.format === "ffa") {
    const match = t.matches[0];
    if (!match)
      return;
    if ((match.history?.length ?? 0) >= (t.bestOf || 1)) {
      match.status = "done";
      const rows = rankedStandings(t);
      t.champion = rows[0]?.index ?? null;
      t.phase = "finished";
    }
    return;
  }
  if (t.matches.some((m) => m.a === null || m.b === null)) {
    const rounds = tournamentRounds(t.size);
    for (const m of t.matches) {
      if (m.status !== "done" || m.winner === null)
        continue;
      if (m.round === rounds - 1) {
        t.champion = m.winner;
        t.phase = "finished";
        continue;
      }
      const next = t.matches.find((x) => x.round === m.round + 1 && x.slot === Math.floor(m.slot / 2));
      if (!next)
        continue;
      if (t.size === 3)
        next.b = m.winner;
      else if (m.slot % 2 === 0)
        next.a = m.winner;
      else
        next.b = m.winner;
      if (next.a !== null && next.b !== null && next.status === "waiting")
        next.status = "ready";
    }
    return;
  }
  const stage = t.stage ?? 0;
  const stageMatches = t.matches.filter((m) => (m.stage ?? 0) === stage);
  if (stageMatches.length === 0)
    return;
  if (!stageMatches.every((m) => m.status === "done"))
    return;
  if (stage === 0 && t.size > 2) {
    const qualifiers = rankedStandings(t, 0).slice(0, t.size - 1).map((r) => r.index);
    let slot = t.matches.length;
    for (let i = 0;i < qualifiers.length; i++) {
      for (let j = i + 1;j < qualifiers.length; j++) {
        t.matches.push({
          id: `f${slot}`,
          round: 1,
          slot: slot++,
          a: qualifiers[i] ?? null,
          b: qualifiers[j] ?? null,
          winner: null,
          roomCode: null,
          status: "ready",
          winsA: 0,
          winsB: 0,
          stage: 1
        });
      }
    }
    t.stage = 1;
    return;
  }
  const rows = rankedStandings(t, stage);
  t.champion = rows[0]?.index ?? null;
  t.phase = "finished";
}
async function loadTournament(ctx, code) {
  const db = ctx.db();
  const rows = await db.select().from(tournaments).where(eq(tournaments.code, code.toUpperCase())).limit(1);
  const row = rows[0];
  if (!row)
    throw new Error("টুর্নামেন্ট পাওয়া যায়নি — কোডটা ঠিক আছে তো?");
  const t = JSON.parse(row.state);
  t.name ??= "টুর্নামেন্ট";
  t.size = typeof t.size === "number" ? t.size : 4;
  t.phase ??= "open";
  t.entrants = Array.isArray(t.entrants) ? t.entrants : [];
  t.matches = Array.isArray(t.matches) ? t.matches : [];
  t.champion ??= null;
  t.lastBotAdvance ??= 0;
  t.bestOf = t.bestOf === 3 || t.bestOf === 5 ? t.bestOf : 1;
  t.bonusAwarded ??= false;
  t.stage = typeof t.stage === "number" ? t.stage : 0;
  t.pointRules = t.pointRules && typeof t.pointRules === "object" ? t.pointRules : undefined;
  t.format = t.format === "ffa" ? "ffa" : "duel";
  for (const m of t.matches) {
    m.winsA = typeof m.winsA === "number" ? m.winsA : 0;
    m.winsB = typeof m.winsB === "number" ? m.winsB : 0;
    m.stage = typeof m.stage === "number" ? m.stage : 0;
    m.history = Array.isArray(m.history) ? m.history : [];
    m.powerA = typeof m.powerA === "number" ? m.powerA : 0;
    m.powerB = typeof m.powerB === "number" ? m.powerB : 0;
    m.placements = Array.isArray(m.placements) ? m.placements : [];
    m.powerAll = Array.isArray(m.powerAll) ? m.powerAll : [];
  }
  for (const e of t.entrants)
    e.avatarKey ??= null;
  return { row, t };
}
async function saveTournament(ctx, row, t) {
  const db = ctx.db();
  const nextState = JSON.stringify(t);
  const updated = await db.update(tournaments).set({ state: nextState, phase: t.phase, updatedAt: new Date }).where(and(eq(tournaments.id, row.id), eq(tournaments.state, row.state))).returning({ id: tournaments.id });
  if (updated.length === 0)
    throw new Error(CONFLICT_MSG);
  row.state = nextState;
  row.phase = t.phase;
  ctx.invalidateQueries();
}
var tournamentViewSchema = object({
  code: string2(),
  name: string2(),
  size: number2(),
  phase: _enum(["open", "playing", "finished"]),
  isHost: boolean2(),
  myEntrant: number2(),
  champion: number2().nullable(),
  bestOf: number2(),
  bonusPoints: number2(),
  stage: number2(),
  format: _enum(["duel", "ffa"]),
  pointRules: object({
    gameWin: number2(),
    seriesWin: number2(),
    championBonus: number2(),
    streak2: number2(),
    streak3: number2(),
    comeback: number2(),
    sweep: number2(),
    mvp: number2(),
    place2: number2(),
    place3: number2(),
    place4: number2()
  }),
  entrants: array(object({
    index: number2(),
    name: string2(),
    avatar: string2(),
    avatarUrl: string2().nullable(),
    isBot: boolean2(),
    isMe: boolean2(),
    level: number2(),
    points: number2(),
    finalPoints: number2(),
    gameWins: number2(),
    seriesWins: number2(),
    trophies: number2(),
    breakdown: object({
      gamePoints: number2(),
      doubleBonus: number2(),
      streakBonus: number2(),
      comebackBonus: number2(),
      seriesBonus: number2(),
      sweepBonus: number2(),
      mvpBonus: number2(),
      powerCards: number2(),
      bestStreak: number2()
    }),
    stats: publicStatsSchema.nullable()
  })),
  matches: array(object({
    id: string2(),
    round: number2(),
    slot: number2(),
    a: number2().nullable(),
    b: number2().nullable(),
    winner: number2().nullable(),
    roomCode: string2().nullable(),
    status: _enum(["waiting", "ready", "playing", "done"]),
    winsA: number2(),
    winsB: number2(),
    stage: number2(),
    history: array(number2()),
    powerA: number2(),
    powerB: number2()
  }))
});
async function tournamentView(ctx, row, t, me) {
  const db = ctx.db();
  const urls = await avatarUrls(ctx, t.entrants.map((e) => e.avatarKey));
  const humanKeys = t.entrants.filter((e) => !e.isBot).map((e) => e.key);
  const statRows = humanKeys.length ? await db.select().from(playerStats).where(inArray(playerStats.identityKey, humanKeys)) : [];
  const statsByKey = new Map(statRows.map((r) => [r.identityKey, publicStats(r)]));
  const standings = tournamentStandings(t);
  const finalStandings = tournamentStandings(t, 1);
  const trophyRows = humanKeys.length ? await db.select().from(tournamentTrophies).where(inArray(tournamentTrophies.identityKey, humanKeys)) : [];
  const trophyCount = new Map;
  for (const r of trophyRows)
    trophyCount.set(r.identityKey, (trophyCount.get(r.identityKey) ?? 0) + 1);
  return {
    code: row.code,
    name: t.name,
    size: t.size,
    phase: t.phase,
    isHost: row.hostKey === me,
    myEntrant: t.entrants.findIndex((e) => e.key === me),
    champion: t.champion,
    bestOf: t.bestOf || 1,
    bonusPoints: pointRules(t).championBonus,
    pointRules: pointRules(t),
    stage: t.stage ?? 0,
    format: t.format === "ffa" ? "ffa" : "duel",
    entrants: t.entrants.map((e, index) => ({
      points: standings[index]?.points ?? 0,
      finalPoints: finalStandings[index]?.points ?? 0,
      gameWins: standings[index]?.gameWins ?? 0,
      seriesWins: standings[index]?.seriesWins ?? 0,
      trophies: e.isBot ? 0 : trophyCount.get(e.key) ?? 0,
      breakdown: {
        gamePoints: standings[index]?.gamePoints ?? 0,
        doubleBonus: standings[index]?.doubleBonus ?? 0,
        streakBonus: standings[index]?.streakBonus ?? 0,
        comebackBonus: standings[index]?.comebackBonus ?? 0,
        seriesBonus: standings[index]?.seriesBonus ?? 0,
        sweepBonus: standings[index]?.sweepBonus ?? 0,
        mvpBonus: standings[index]?.mvpBonus ?? 0,
        powerCards: standings[index]?.powerCards ?? 0,
        bestStreak: standings[index]?.bestStreak ?? 0
      },
      index,
      name: e.name,
      avatar: e.avatar,
      avatarUrl: e.avatarKey ? urls.get(e.avatarKey) ?? null : null,
      isBot: e.isBot,
      isMe: e.key === me,
      level: e.isBot ? 0 : statsByKey.get(e.key)?.level.level ?? 1,
      stats: e.isBot ? null : statsByKey.get(e.key) ?? publicStats(undefined)
    })),
    matches: t.matches.map((m) => ({
      ...m,
      history: Array.isArray(m.history) ? m.history : [],
      powerA: m.powerA ?? 0,
      powerB: m.powerB ?? 0
    }))
  };
}
var TOURNAMENT_SETTINGS = {
  cardsPerPlayer: 7,
  maxPlayers: 2,
  timerSec: 30,
  stacking: true,
  isPublic: false,
  drawUntilPlayable: false,
  unoPenalty: true,
  unoPenaltyOnce: true,
  forcePlay: false,
  wildFourStrict: false,
  botLevel: 2,
  targetScore: 0
};
async function ensureMatchRoom(ctx, tRow, t, match) {
  if (match.roomCode) {
    try {
      return await loadRoom(ctx, match.roomCode);
    } catch {
      match.roomCode = null;
    }
  }
  const a = match.a !== null ? t.entrants[match.a] : undefined;
  const b = match.b !== null ? t.entrants[match.b] : undefined;
  if (!a || !b || match.a === null || match.b === null)
    throw new Error("ম্যাচের দুই খেলোয়াড় এখনো ঠিক হয়নি");
  const db = ctx.db();
  const state = newState({ ...TOURNAMENT_SETTINGS });
  for (const e of [a, b]) {
    state.players.push({
      key: e.key,
      name: e.name,
      avatar: e.avatar,
      avatarKey: e.avatarKey,
      isBot: e.isBot,
      left: false,
      hand: [],
      score: 0,
      wins: 0,
      unoArmed: false,
      unoSettled: false,
      shareHandWithPlaced: false,
      place: null,
      roundPoints: 0
    });
  }
  state.tournament = {
    code: tRow.code,
    matchId: match.id,
    entrants: [match.a, match.b],
    entered: [a.isBot, b.isBot],
    createdAt: Date.now(),
    power: [0, 0]
  };
  startRound(state);
  if (!(a.isBot && b.isBot))
    state.turnDeadline = null;
  const hostKey = !a.isBot ? a.key : !b.isBot ? b.key : tRow.hostKey;
  let row;
  for (let attempt = 0;attempt < 8 && !row; attempt++) {
    const inserted = await db.insert(rooms).values({
      code: makeCode(),
      hostKey,
      phase: state.phase,
      isPublic: 0,
      state: JSON.stringify(state)
    }).onConflictDoNothing().returning();
    row = inserted[0];
  }
  if (!row)
    throw new Error("ম্যাচের রুম তৈরি করা গেল না, আবার চেষ্টা করো");
  match.roomCode = row.code;
  match.status = "playing";
  await saveTournament(ctx, tRow, t);
  await saveRoom(ctx, row, state);
  return { row, state };
}
function recordMatchGame(t, match, winnerEntrant, power) {
  if (winnerEntrant === null || match.status === "done")
    return;
  if (winnerEntrant === match.a)
    match.winsA += 1;
  else if (winnerEntrant === match.b)
    match.winsB += 1;
  else
    return;
  match.history = [...match.history ?? [], winnerEntrant];
  if (power) {
    match.powerA = (match.powerA ?? 0) + (power[0] ?? 0);
    match.powerB = (match.powerB ?? 0) + (power[1] ?? 0);
  }
  if (match.winsA + match.winsB >= (t.bestOf || 1)) {
    match.winner = match.winsA === match.winsB ? winnerEntrant : match.winsA > match.winsB ? match.a : match.b;
    match.status = "done";
    advanceBracket(t);
  } else {
    match.status = "ready";
    match.roomCode = null;
  }
}
async function awardChampionBonus(ctx, t, code) {
  if (t.champion === null || t.bonusAwarded)
    return;
  const champ = t.entrants[t.champion];
  t.bonusAwarded = true;
  if (!champ || champ.isBot)
    return;
  const player = {
    key: champ.key,
    name: champ.name,
    avatar: champ.avatar,
    avatarKey: champ.avatarKey,
    isBot: false,
    left: false,
    hand: [],
    score: 0,
    wins: 0,
    unoArmed: false,
    unoSettled: false,
    shareHandWithPlaced: false,
    place: null,
    roundPoints: 0
  };
  await bumpPlayerStats(ctx, player, {
    wins: 0,
    games: 0,
    abandoned: 0,
    points: pointRules(t).championBonus
  });
  await recordDaily(ctx, player, {
    wins: 0,
    games: 0,
    points: pointRules(t).championBonus
  });
  if (code) {
    const db = ctx.db();
    await db.insert(tournamentTrophies).values({
      identityKey: champ.key,
      tournamentCode: code,
      title: t.name,
      points: tournamentStandings(t)[t.champion]?.points ?? 0
    }).onConflictDoNothing();
  }
}
async function ensureFfaRoom(ctx, tRow, t, match) {
  if (match.roomCode) {
    try {
      return await loadRoom(ctx, match.roomCode);
    } catch {
      match.roomCode = null;
    }
  }
  const db = ctx.db();
  const state = newState({
    ...TOURNAMENT_SETTINGS,
    maxPlayers: t.entrants.length
  });
  for (const e of t.entrants) {
    state.players.push({
      key: e.key,
      name: e.name,
      avatar: e.avatar,
      avatarKey: e.avatarKey,
      isBot: e.isBot,
      left: false,
      hand: [],
      score: 0,
      wins: 0,
      unoArmed: false,
      unoSettled: false,
      shareHandWithPlaced: false,
      place: null,
      roundPoints: 0
    });
  }
  state.tournament = {
    code: tRow.code,
    matchId: match.id,
    entrants: t.entrants.map((_, i) => i),
    entered: t.entrants.map((e) => e.isBot),
    createdAt: Date.now(),
    power: t.entrants.map(() => 0)
  };
  startRound(state);
  if (!t.entrants.every((e) => e.isBot))
    state.turnDeadline = null;
  let row;
  for (let attempt = 0;attempt < 8 && !row; attempt++) {
    const inserted = await db.insert(rooms).values({
      code: makeCode(),
      hostKey: tRow.hostKey,
      phase: state.phase,
      isPublic: 0,
      state: JSON.stringify(state)
    }).onConflictDoNothing().returning();
    row = inserted[0];
  }
  if (!row)
    throw new Error("ম্যাচের রুম তৈরি করা গেল না, আবার চেষ্টা করো");
  match.roomCode = row.code;
  match.status = "playing";
  await saveTournament(ctx, tRow, t);
  await saveRoom(ctx, row, state);
  return { row, state };
}
function recordFfaGame(t, match, state) {
  if (match.status === "done" || !state.tournament)
    return;
  const places = state.players.map((player, seat) => ({
    entrant: state.tournament?.entrants[seat] ?? seat,
    place: player.place ?? 99
  })).sort((x, y) => x.place - y.place).map((x) => x.entrant);
  match.placements = [...match.placements ?? [], places];
  match.history = [...match.history ?? [], places[0] ?? 0];
  const powerAll = [...match.powerAll ?? []];
  (state.tournament.power ?? []).forEach((count, seat) => {
    const entrant = state.tournament?.entrants[seat] ?? seat;
    powerAll[entrant] = (powerAll[entrant] ?? 0) + count;
  });
  match.powerAll = powerAll;
  if ((match.history?.length ?? 0) >= (t.bestOf || 1)) {
    advanceBracket(t);
  } else {
    match.status = "ready";
    match.roomCode = null;
  }
}
async function recordTournamentWinner(ctx, state) {
  if (state.phase !== "finished" || !state.tournament || state.winnerSeat === null)
    return;
  const winnerEntrant = state.tournament.entrants[state.winnerSeat] ?? null;
  for (let attempt = 0;attempt < 4; attempt++) {
    try {
      const { row, t } = await loadTournament(ctx, state.tournament.code);
      const match = t.matches.find((m) => m.id === state.tournament?.matchId);
      if (!match || match.status === "done")
        return;
      if (t.format === "ffa")
        recordFfaGame(t, match, state);
      else
        recordMatchGame(t, match, winnerEntrant, state.tournament.power);
      await awardChampionBonus(ctx, t, row.code);
      await saveTournament(ctx, row, t);
      return;
    } catch (e) {
      if (e instanceof Error && e.message === CONFLICT_MSG)
        continue;
      return;
    }
  }
}
function markTournamentEntered(state, me) {
  if (!state.tournament?.entered || state.phase !== "playing")
    return false;
  const seat = state.players.findIndex((p) => p.key === me);
  if (seat < 0 || state.tournament.entered[seat])
    return false;
  state.tournament.entered[seat] = true;
  if (state.tournament.entered.every(Boolean) && state.turnDeadline === null)
    setDeadline(state);
  return true;
}
async function advanceTournamentBots(ctx, tRow, t) {
  if (t.phase !== "playing")
    return;
  const now = Date.now();
  if (now - t.lastBotAdvance < 900)
    return;
  let touched = false;
  if (t.format === "ffa") {
    const match = t.matches[0];
    if (match && match.status === "playing" && match.roomCode) {
      try {
        const { row, state } = await loadRoom(ctx, match.roomCode);
        if (state.phase === "finished" && state.winnerSeat !== null) {
          recordFfaGame(t, match, state);
          await awardChampionBonus(ctx, t, tRow.code);
          t.lastBotAdvance = now;
          await saveTournament(ctx, tRow, t);
          return;
        }
        if (state.phase === "playing") {
          let moves = 0;
          while (state.phase === "playing" && moves < 4 && state.players[state.turn] && botControlled(state, state.players[state.turn])) {
            botMove(state);
            moves += 1;
          }
          if (moves === 0 && state.turnDeadline !== null && now > state.turnDeadline) {
            applyTimeout(state);
            moves = 1;
          }
          if (moves > 0) {
            await saveRoom(ctx, row, state);
            t.lastBotAdvance = now;
            try {
              await saveTournament(ctx, tRow, t);
            } catch {}
          }
        }
      } catch {}
    }
    return;
  }
  for (const match of t.matches) {
    if (match.a === null || match.b === null || match.status === "done")
      continue;
    const a = t.entrants[match.a];
    const b = t.entrants[match.b];
    const botVsBot = !!a?.isBot && !!b?.isBot;
    if (match.status === "ready") {
      if (!botVsBot)
        continue;
      try {
        await ensureMatchRoom(ctx, tRow, t, match);
        touched = true;
      } catch {}
      continue;
    }
    if (match.status === "playing" && match.roomCode) {
      try {
        const { row, state } = await loadRoom(ctx, match.roomCode);
        if (state.phase === "finished" && state.winnerSeat !== null) {
          recordMatchGame(t, match, state.tournament?.entrants[state.winnerSeat] ?? null, state.tournament?.power);
          await awardChampionBonus(ctx, t, tRow.code);
          touched = true;
          continue;
        }
        if (state.phase !== "playing")
          continue;
        let moves = 0;
        if (botVsBot) {
          while (state.phase === "playing" && moves < 4 && state.players[state.turn] && botControlled(state, state.players[state.turn])) {
            botMove(state);
            moves += 1;
          }
        } else if (state.turnDeadline !== null && now > state.turnDeadline || state.turnDeadline === null && state.tournament?.entered && !state.tournament.entered.every(Boolean) && now - (state.tournament.createdAt ?? now) > 180000) {
          applyTimeout(state);
          moves = 1;
        }
        if (moves > 0) {
          await saveRoom(ctx, row, state);
          touched = true;
        }
      } catch (e) {
        if (e instanceof Error && e.message === CONFLICT_MSG)
          continue;
        if (!botVsBot)
          continue;
        match.roomCode = null;
        match.status = "ready";
        touched = true;
      }
    }
  }
  if (touched) {
    t.lastBotAdvance = now;
    try {
      const fresh = await loadTournament(ctx, tRow.code);
      for (const m of t.matches) {
        const fm = fresh.t.matches.find((x) => x.id === m.id);
        if (fm && m.winsA + m.winsB > fm.winsA + fm.winsB) {
          fm.winsA = m.winsA;
          fm.winsB = m.winsB;
          fm.history = m.history;
          fm.powerA = m.powerA;
          fm.powerB = m.powerB;
          fm.placements = m.placements;
          fm.powerAll = m.powerAll;
          fm.winner = m.winner;
          fm.status = m.status;
          if (m.status === "ready")
            fm.roomCode = null;
        }
        if (m.status === "done" && fm && fm.status !== "done") {
          fm.winner = m.winner;
          fm.status = "done";
        }
        if (fm && !fm.roomCode && m.roomCode) {
          fm.roomCode = m.roomCode;
          if (fm.status === "ready")
            fm.status = "playing";
        }
      }
      advanceBracket(fresh.t);
      await awardChampionBonus(ctx, fresh.t, fresh.row.code);
      fresh.t.lastBotAdvance = now;
      await saveTournament(ctx, fresh.row, fresh.t);
      Object.assign(t, fresh.t);
      tRow.state = fresh.row.state;
    } catch {}
  }
}
function b64urlEncode(bytes) {
  let binary = "";
  for (const b of bytes)
    binary += String.fromCharCode(b);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
function b64urlDecode(value) {
  const padded = value.replace(/-/g, "+").replace(/_/g, "/");
  const binary = atob(padded + "=".repeat((4 - padded.length % 4) % 4));
  const bytes = new Uint8Array(binary.length);
  for (let i = 0;i < binary.length; i++)
    bytes[i] = binary.charCodeAt(i);
  return bytes;
}
function concatBytes(...parts) {
  const total = parts.reduce((n, p) => n + p.length, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
}
async function hmacSha256(key, data) {
  const cryptoKey = await crypto.subtle.importKey("raw", key, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return new Uint8Array(await crypto.subtle.sign("HMAC", cryptoKey, data));
}
async function hkdfExpand(prk, info, length) {
  const out = [];
  let previous = new Uint8Array(0);
  let produced = 0;
  for (let counter = 1;produced < length; counter++) {
    previous = await hmacSha256(prk, concatBytes(previous, info, new Uint8Array([counter])));
    out.push(previous);
    produced += previous.length;
  }
  return concatBytes(...out).slice(0, length);
}
async function getVapidKeys(ctx) {
  const db = ctx.db();
  const read = async () => {
    const rows = await db.select().from(serverConfig).where(eq(serverConfig.key, "vapid")).limit(1);
    if (!rows[0])
      return null;
    try {
      return JSON.parse(rows[0].value);
    } catch {
      return null;
    }
  };
  const existing = await read();
  if (existing)
    return existing;
  const pair = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
  const jwk = await crypto.subtle.exportKey("jwk", pair.privateKey);
  const rawPublic = concatBytes(new Uint8Array([4]), b64urlDecode(jwk.x ?? ""), b64urlDecode(jwk.y ?? ""));
  const keys = {
    publicKey: b64urlEncode(rawPublic),
    privateJwk: jwk
  };
  await db.insert(serverConfig).values({ key: "vapid", value: JSON.stringify(keys) }).onConflictDoNothing();
  return await read() ?? keys;
}
async function vapidAuthorization(endpoint, keys) {
  const aud = new URL(endpoint).origin;
  const header = b64urlEncode(new TextEncoder().encode(JSON.stringify({ typ: "JWT", alg: "ES256" })));
  const payload = b64urlEncode(new TextEncoder().encode(JSON.stringify({
    aud,
    exp: Math.floor(Date.now() / 1000) + 12 * 3600,
    sub: "mailto:uno-multiplayer@example.com"
  })));
  const signingInput = `${header}.${payload}`;
  const privateKey = await crypto.subtle.importKey("jwk", keys.privateJwk, { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]);
  const signature = new Uint8Array(await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, privateKey, new TextEncoder().encode(signingInput)));
  return `vapid t=${signingInput}.${b64urlEncode(signature)}, k=${keys.publicKey}`;
}
async function encryptPushPayload(subscription, plaintext) {
  const clientPublic = b64urlDecode(subscription.p256dh);
  const authSecret = b64urlDecode(subscription.auth);
  const ephemeral = await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]);
  const serverPublic = new Uint8Array(await crypto.subtle.exportKey("raw", ephemeral.publicKey));
  const clientKey = await crypto.subtle.importKey("raw", clientPublic, { name: "ECDH", namedCurve: "P-256" }, false, []);
  const ecdhSecret = new Uint8Array(await crypto.subtle.deriveBits({ name: "ECDH", public: clientKey }, ephemeral.privateKey, 256));
  const encoder = new TextEncoder;
  const prkKey = await hmacSha256(authSecret, ecdhSecret);
  const keyInfo = concatBytes(encoder.encode("WebPush: info\x00"), clientPublic, serverPublic);
  const ikm = await hkdfExpand(prkKey, keyInfo, 32);
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const prk = await hmacSha256(salt, ikm);
  const cek = await hkdfExpand(prk, encoder.encode("Content-Encoding: aes128gcm\x00"), 16);
  const nonce = await hkdfExpand(prk, encoder.encode("Content-Encoding: nonce\x00"), 12);
  const aesKey = await crypto.subtle.importKey("raw", cek, { name: "AES-GCM" }, false, ["encrypt"]);
  const padded = concatBytes(encoder.encode(plaintext), new Uint8Array([2]));
  const ciphertext = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv: nonce }, aesKey, padded));
  const recordSize = new Uint8Array(4);
  new DataView(recordSize.buffer).setUint32(0, 4096);
  return concatBytes(salt, recordSize, new Uint8Array([serverPublic.length]), serverPublic, ciphertext);
}
function isAllowedPushEndpoint(endpoint) {
  let url;
  try {
    url = new URL(endpoint);
  } catch {
    return false;
  }
  if (url.protocol !== "https:")
    return false;
  if (url.username || url.password)
    return false;
  if (url.port && url.port !== "443")
    return false;
  const host = url.hostname.toLowerCase();
  return host === "fcm.googleapis.com" || host === "web.push.apple.com" || host.endsWith(".push.apple.com") || host.endsWith(".push.services.mozilla.com") || host.endsWith(".notify.windows.com");
}
async function sendWebPushToUser(ctx, identityKey, payload) {
  try {
    const db = ctx.db();
    const subs = await db.select().from(pushSubscriptions).where(eq(pushSubscriptions.identityKey, identityKey));
    if (subs.length === 0)
      return;
    const keys = await getVapidKeys(ctx);
    const text = JSON.stringify(payload);
    await Promise.all(subs.map(async (sub) => {
      if (!isAllowedPushEndpoint(sub.endpoint)) {
        await db.delete(pushSubscriptions).where(eq(pushSubscriptions.id, sub.id));
        return;
      }
      try {
        const body = await encryptPushPayload(sub, text);
        const response = await fetch(sub.endpoint, {
          method: "POST",
          headers: {
            Authorization: await vapidAuthorization(sub.endpoint, keys),
            "Content-Encoding": "aes128gcm",
            "Content-Type": "application/octet-stream",
            TTL: "600",
            Urgency: "high"
          },
          body,
          signal: AbortSignal.timeout(6000),
          redirect: "manual"
        });
        if (response.status === 401 || response.status === 403 || response.status === 404 || response.status === 410) {
          await db.delete(pushSubscriptions).where(eq(pushSubscriptions.id, sub.id));
        }
      } catch {}
    }));
  } catch {}
}
async function fcmServiceAccount(ctx) {
  let raw = ctx.fcmServiceAccount;
  if (!raw || typeof raw !== "object") {
    try {
      const db = ctx.db();
      const row = (await db.select().from(serverConfig).where(eq(serverConfig.key, "fcm_service_account")).limit(1))[0];
      if (row?.value)
        raw = JSON.parse(row.value);
    } catch {
      return null;
    }
  }
  if (!raw || typeof raw !== "object")
    return null;
  const sa = raw;
  const projectId = sa.project_id;
  const clientEmail = sa.client_email;
  const privateKey = sa.private_key;
  if (typeof projectId !== "string" || !/^[a-z0-9-]+$/.test(projectId) || typeof clientEmail !== "string" || !clientEmail.includes("@") || typeof privateKey !== "string" || !privateKey.includes("BEGIN PRIVATE KEY"))
    return null;
  return { projectId, clientEmail, privateKeyPem: privateKey };
}
var fcmTokenCache = null;
var fcmTokenFailureUntil = 0;
async function fcmAccessToken(sa) {
  if (fcmTokenCache && fcmTokenCache.email === sa.clientEmail && fcmTokenCache.expiresAt > Date.now() + 60000)
    return fcmTokenCache.token;
  if (Date.now() < fcmTokenFailureUntil)
    return null;
  try {
    const now = Math.floor(Date.now() / 1000);
    const header = b64urlEncode(new TextEncoder().encode(JSON.stringify({ alg: "RS256", typ: "JWT" })));
    const claims = b64urlEncode(new TextEncoder().encode(JSON.stringify({
      iss: sa.clientEmail,
      scope: "https://www.googleapis.com/auth/firebase.messaging",
      aud: "https://oauth2.googleapis.com/token",
      iat: now,
      exp: now + 3600
    })));
    const signingInput = `${header}.${claims}`;
    const der = b64urlDecode(sa.privateKeyPem.replace(/-----BEGIN PRIVATE KEY-----/, "").replace(/-----END PRIVATE KEY-----/, "").replace(/\s+/g, "").replace(/\+/g, "-").replace(/\//g, "_"));
    const key = await crypto.subtle.importKey("pkcs8", der, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["sign"]);
    const signature = new Uint8Array(await crypto.subtle.sign("RSASSA-PKCS1-v1_5", key, new TextEncoder().encode(signingInput)));
    const assertion = `${signingInput}.${b64urlEncode(signature)}`;
    const response = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
        assertion
      }).toString(),
      signal: AbortSignal.timeout(5000)
    });
    if (!response.ok) {
      fcmTokenFailureUntil = Date.now() + 60000;
      return null;
    }
    const data = await response.json();
    if (!data.access_token)
      return null;
    fcmTokenCache = {
      token: data.access_token,
      expiresAt: Date.now() + (data.expires_in ?? 3600) * 1000,
      email: sa.clientEmail
    };
    return data.access_token;
  } catch {
    fcmTokenFailureUntil = Date.now() + 60000;
    return null;
  }
}
async function sendFcmToUser(ctx, identityKey, payload) {
  try {
    const sa = await fcmServiceAccount(ctx);
    if (!sa)
      return;
    const db = ctx.db();
    const rows = await db.select().from(fcmTokens).where(eq(fcmTokens.identityKey, identityKey));
    if (rows.length === 0)
      return;
    const accessToken = await fcmAccessToken(sa);
    if (!accessToken)
      return;
    await Promise.all(rows.map(async (row) => {
      try {
        const response = await fetch(`https://fcm.googleapis.com/v1/projects/${sa.projectId}/messages:send`, {
          method: "POST",
          headers: {
            authorization: `Bearer ${accessToken}`,
            "content-type": "application/json"
          },
          body: JSON.stringify({
            message: {
              token: row.token,
              notification: { title: payload.title, body: payload.body },
              data: {
                inviteId: payload.inviteId !== null ? String(payload.inviteId) : "",
                type: payload.inviteId !== null ? "invite" : "friend"
              },
              android: {
                priority: "HIGH",
                ttl: "600s",
                notification: {
                  channel_id: "uno_invites",
                  tag: payload.inviteId !== null ? `uno-invite-${payload.inviteId}` : "uno-friend"
                }
              }
            }
          }),
          signal: AbortSignal.timeout(5000)
        });
        if (response.status === 404 || response.status === 400) {
          const text = await response.text().catch(() => "");
          if (/UNREGISTERED|registration-token-not-registered|INVALID_ARGUMENT/i.test(text))
            await db.delete(fcmTokens).where(eq(fcmTokens.id, row.id));
        }
      } catch {}
    }));
  } catch {}
}
async function sendPushToUser(ctx, identityKey, payload) {
  await Promise.all([
    sendWebPushToUser(ctx, identityKey, payload),
    sendFcmToUser(ctx, identityKey, payload)
  ]);
}
var GOOGLE_CLIENT_ID_RE = /^[0-9]+-[a-z0-9]+\.apps\.googleusercontent\.com$/;
async function googleClientId(ctx) {
  const raw = ctx.googleClientId;
  if (typeof raw === "string" && GOOGLE_CLIENT_ID_RE.test(raw.trim()))
    return raw.trim();
  try {
    const db = ctx.db();
    const row = (await db.select().from(serverConfig).where(eq(serverConfig.key, "google_client_id")).limit(1))[0];
    if (row) {
      const value = row.value.trim();
      return GOOGLE_CLIENT_ID_RE.test(value) ? value : null;
    }
    return "508990332468-qbv7pt4oid90a2ijo6fdecqb110gh9on.apps.googleusercontent.com";
  } catch {
    return null;
  }
}
var googleJwksCache = null;
async function verifyGoogleIdToken(idToken, clientId) {
  const fail = () => {
    throw new Error("Gmail দিয়ে ঢোকা গেল না — আবার চেষ্টা করো");
  };
  const parts = idToken.split(".");
  if (parts.length !== 3)
    fail();
  const [headerPart, payloadPart, signaturePart] = parts;
  let header;
  let payload;
  try {
    header = JSON.parse(new TextDecoder().decode(b64urlDecode(headerPart)));
    payload = JSON.parse(new TextDecoder().decode(b64urlDecode(payloadPart)));
  } catch {
    fail();
    throw new Error("unreachable");
  }
  if (header.alg !== "RS256" || typeof header.kid !== "string")
    fail();
  if (!googleJwksCache || googleJwksCache.expiresAt < Date.now()) {
    const response = await fetch("https://www.googleapis.com/oauth2/v3/certs", {
      signal: AbortSignal.timeout(5000)
    }).catch(() => null);
    if (!response?.ok)
      fail();
    const data = await response.json().catch(() => null);
    if (!data?.keys?.length)
      fail();
    googleJwksCache = { keys: data.keys, expiresAt: Date.now() + 60 * 60 * 1000 };
  }
  const jwk = googleJwksCache.keys.find((k) => k.kid === header.kid);
  if (!jwk) {
    googleJwksCache = null;
    fail();
  }
  let valid = false;
  try {
    const key = await crypto.subtle.importKey("jwk", { kty: "RSA", n: jwk.n, e: jwk.e }, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["verify"]);
    valid = await crypto.subtle.verify("RSASSA-PKCS1-v1_5", key, b64urlDecode(signaturePart), new TextEncoder().encode(`${headerPart}.${payloadPart}`));
  } catch {
    valid = false;
  }
  if (!valid)
    fail();
  const nowSec = Math.floor(Date.now() / 1000);
  const aud = payload.aud;
  const audOk = aud === clientId || Array.isArray(aud) && aud.includes(clientId);
  if (payload.iss !== "accounts.google.com" && payload.iss !== "https://accounts.google.com" || !audOk || typeof payload.exp !== "number" || payload.exp <= nowSec || typeof payload.sub !== "string" || !payload.sub || typeof payload.email !== "string" || !payload.email.includes("@") || payload.email_verified !== true)
    fail();
  return {
    sub: payload.sub,
    email: payload.email,
    name: typeof payload.name === "string" ? payload.name.slice(0, 80) : "",
    picture: typeof payload.picture === "string" && payload.picture.startsWith("https://") ? payload.picture.slice(0, 500) : null
  };
}
async function mergeIdentityInto(ctx, fromKey, toKey) {
  if (fromKey === toKey)
    return;
  const db = ctx.db();
  const fromStats = (await db.select().from(playerStats).where(eq(playerStats.identityKey, fromKey)).limit(1))[0];
  if (fromStats) {
    const toStats = (await db.select().from(playerStats).where(eq(playerStats.identityKey, toKey)).limit(1))[0];
    if (toStats) {
      await db.update(playerStats).set({
        wins: toStats.wins + fromStats.wins,
        games: toStats.games + fromStats.games,
        abandoned: toStats.abandoned + fromStats.abandoned,
        points: toStats.points + fromStats.points,
        updatedAt: new Date
      }).where(eq(playerStats.identityKey, toKey));
      await db.delete(playerStats).where(eq(playerStats.identityKey, fromKey));
    } else {
      await db.update(playerStats).set({ identityKey: toKey, updatedAt: new Date }).where(eq(playerStats.identityKey, fromKey));
    }
  }
  const fromDaily = await db.select().from(dailyStats).where(eq(dailyStats.identityKey, fromKey));
  for (const row of fromDaily) {
    const existing = (await db.select().from(dailyStats).where(and(eq(dailyStats.identityKey, toKey), eq(dailyStats.day, row.day))).limit(1))[0];
    if (existing) {
      await db.update(dailyStats).set({
        wins: existing.wins + row.wins,
        games: existing.games + row.games,
        points: existing.points + row.points,
        updatedAt: new Date
      }).where(and(eq(dailyStats.identityKey, toKey), eq(dailyStats.day, row.day)));
      await db.delete(dailyStats).where(and(eq(dailyStats.identityKey, fromKey), eq(dailyStats.day, row.day)));
    } else {
      await db.update(dailyStats).set({ identityKey: toKey, updatedAt: new Date }).where(and(eq(dailyStats.identityKey, fromKey), eq(dailyStats.day, row.day)));
    }
  }
  const links = await db.select().from(friendships).where(or(eq(friendships.requesterKey, fromKey), eq(friendships.addresseeKey, fromKey), eq(friendships.requesterKey, toKey), eq(friendships.addresseeKey, toKey)));
  const seenPairs = new Set;
  for (const link of links) {
    const requester = link.requesterKey === fromKey ? toKey : link.requesterKey;
    const addressee = link.addresseeKey === fromKey ? toKey : link.addresseeKey;
    const pair = [requester, addressee].sort().join("|");
    if (requester === addressee || seenPairs.has(pair)) {
      await db.delete(friendships).where(eq(friendships.id, link.id));
      continue;
    }
    seenPairs.add(pair);
    if (requester !== link.requesterKey || addressee !== link.addresseeKey) {
      await db.update(friendships).set({ requesterKey: requester, addresseeKey: addressee, updatedAt: new Date }).where(eq(friendships.id, link.id));
    }
  }
  await db.update(privateMessages).set({ fromKey: toKey }).where(eq(privateMessages.fromKey, fromKey));
  await db.update(privateMessages).set({ toKey }).where(eq(privateMessages.toKey, fromKey));
  await db.update(gameInvites).set({ fromKey: toKey }).where(eq(gameInvites.fromKey, fromKey));
  await db.update(gameInvites).set({ toKey }).where(eq(gameInvites.toKey, fromKey));
  await db.update(pushSubscriptions).set({ identityKey: toKey, updatedAt: new Date }).where(eq(pushSubscriptions.identityKey, fromKey));
  await db.update(fcmTokens).set({ identityKey: toKey, updatedAt: new Date }).where(eq(fcmTokens.identityKey, fromKey));
  const fromProfile = (await db.select().from(playerProfiles).where(eq(playerProfiles.identityKey, fromKey)).limit(1))[0];
  if (fromProfile?.avatarKey) {
    const toProfile = (await db.select().from(playerProfiles).where(eq(playerProfiles.identityKey, toKey)).limit(1))[0];
    if (toProfile && !toProfile.avatarKey) {
      await db.update(playerProfiles).set({ avatarKey: fromProfile.avatarKey, updatedAt: new Date }).where(eq(playerProfiles.identityKey, toKey));
    }
  }
  await db.delete(playerProfiles).where(eq(playerProfiles.identityKey, fromKey));
  await db.update(tournamentTrophies).set({ identityKey: toKey }).where(eq(tournamentTrophies.identityKey, fromKey));
}
var friendPersonSchema = object({
  publicId: string2(),
  name: string2(),
  avatar: string2(),
  avatarUrl: string2().nullable(),
  level: number2(),
  online: boolean2(),
  inGame: boolean2(),
  lastSeenAt: number2()
});
function makePublicId() {
  return String(1e4 + Math.floor(Math.random() * 90000));
}
function deterministicPublicId(identity, salt = 0) {
  const hash = (seed) => {
    let h1 = 3735928559 ^ seed;
    let h2 = 1103547991 ^ seed;
    for (let i = 0;i < identity.length; i++) {
      const ch = identity.charCodeAt(i);
      h1 = Math.imul(h1 ^ ch, 2654435761);
      h2 = Math.imul(h2 ^ ch, 1597334677);
    }
    h1 = Math.imul(h1 ^ h1 >>> 16, 2246822507) ^ Math.imul(h2 ^ h2 >>> 13, 3266489909);
    h2 = Math.imul(h2 ^ h2 >>> 16, 2246822507) ^ Math.imul(h1 ^ h1 >>> 13, 3266489909);
    return 4294967296 * (2097151 & h2) + (h1 >>> 0);
  };
  const n = hash(2654435769 ^ Math.imul(salt + 1, 2246822507));
  return String(1e4 + n % 90000);
}
var SAVED_PLACEHOLDER_PREFIX = "saved:";
async function mergePlaceholderInto(ctx, placeholderKey, me) {
  const db = ctx.db();
  await db.update(friendships).set({ requesterKey: me }).where(eq(friendships.requesterKey, placeholderKey));
  await db.update(friendships).set({ addresseeKey: me }).where(eq(friendships.addresseeKey, placeholderKey));
  await db.update(gameInvites).set({ fromKey: me }).where(eq(gameInvites.fromKey, placeholderKey));
  await db.update(gameInvites).set({ toKey: me }).where(eq(gameInvites.toKey, placeholderKey));
}
async function upsertProfile(ctx, me, name, avatar, avatarKey) {
  const db = ctx.db();
  const now = new Date;
  const existing = await db.select().from(playerProfiles).where(eq(playerProfiles.identityKey, me)).limit(1);
  const prev = existing[0];
  const candidates = Array.from({ length: 16 }, (_, salt) => deterministicPublicId(me, salt));
  if (prev) {
    let publicId = prev.publicId;
    if (!/^\d{5}$/.test(publicId)) {
      for (const candidate of candidates) {
        const holder = await db.select().from(playerProfiles).where(eq(playerProfiles.publicId, candidate)).limit(1);
        const held = holder[0];
        if (!held) {
          publicId = candidate;
          break;
        }
        if (held.identityKey === `${SAVED_PLACEHOLDER_PREFIX}${candidate}`) {
          await mergePlaceholderInto(ctx, held.identityKey, me);
          await db.delete(playerProfiles).where(eq(playerProfiles.identityKey, held.identityKey));
          publicId = candidate;
          break;
        }
      }
      for (let i = 0;i < 8 && !/^\d{5}$/.test(publicId); i++) {
        const candidate = makePublicId();
        const holder = await db.select().from(playerProfiles).where(eq(playerProfiles.publicId, candidate)).limit(1);
        if (!holder[0])
          publicId = candidate;
      }
    }
    const updated = await db.update(playerProfiles).set({
      name,
      avatar,
      avatarKey: avatarKey ?? prev.avatarKey,
      publicId,
      lastSeenAt: now,
      updatedAt: now
    }).where(eq(playerProfiles.identityKey, me)).returning();
    return updated[0] ?? prev;
  }
  for (const candidate of candidates) {
    const holder = await db.select().from(playerProfiles).where(eq(playerProfiles.publicId, candidate)).limit(1);
    const held = holder[0];
    if (held && held.identityKey === `${SAVED_PLACEHOLDER_PREFIX}${candidate}`) {
      await mergePlaceholderInto(ctx, held.identityKey, me);
      const claimed = await db.update(playerProfiles).set({
        identityKey: me,
        name,
        avatar,
        avatarKey: avatarKey ?? held.avatarKey,
        createdAt: now,
        lastSeenAt: now,
        updatedAt: now
      }).where(eq(playerProfiles.identityKey, held.identityKey)).returning();
      if (claimed[0])
        return claimed[0];
    }
    if (held)
      continue;
    const inserted = await db.insert(playerProfiles).values({
      identityKey: me,
      publicId: candidate,
      name,
      avatar,
      avatarKey,
      lastSeenAt: now,
      createdAt: now,
      updatedAt: now
    }).onConflictDoNothing().returning();
    if (inserted[0])
      return inserted[0];
    const again = await db.select().from(playerProfiles).where(eq(playerProfiles.identityKey, me)).limit(1);
    if (again[0])
      return again[0];
  }
  throw new Error("প্রোফাইল তৈরি করা গেল না, আবার চেষ্টা করো");
}
async function profileByPublicId(ctx, publicId) {
  const db = ctx.db();
  const rows = await db.select().from(playerProfiles).where(eq(playerProfiles.publicId, publicId)).limit(1);
  const row = rows[0];
  if (!row)
    throw new Error("এই খেলোয়াড়কে পাওয়া গেল না");
  return row;
}
async function relationsFor(ctx, me, keys) {
  const map = new Map;
  const others = keys.filter((k) => k !== me);
  if (others.length === 0)
    return map;
  const db = ctx.db();
  const rows = await db.select().from(friendships).where(or(and(eq(friendships.requesterKey, me), inArray(friendships.addresseeKey, others)), and(eq(friendships.addresseeKey, me), inArray(friendships.requesterKey, others))));
  for (const r of rows) {
    const other = r.requesterKey === me ? r.addresseeKey : r.requesterKey;
    map.set(other, r.status === "accepted" ? "friend" : r.requesterKey === me ? "pending_out" : "pending_in");
  }
  return map;
}
async function friendPeople(ctx, profiles) {
  if (profiles.length === 0)
    return [];
  const db = ctx.db();
  const urls = await avatarUrls(ctx, profiles.map((p) => p.avatarKey));
  const stats = await db.select().from(playerStats).where(inArray(playerStats.identityKey, profiles.map((p) => p.identityKey)));
  const levelByKey = new Map(stats.map((s) => [s.identityKey, levelInfo(s.wins, s.games, s.points).level]));
  const now = Date.now();
  const wanted = new Set(profiles.filter((p) => now - p.lastSeenAt.getTime() < 120000).map((p) => p.identityKey));
  const playingKeys = new Set;
  const liveRooms = wanted.size === 0 ? [] : await db.select({ state: rooms.state }).from(rooms).where(and(eq(rooms.phase, "playing"), gt(rooms.updatedAt, new Date(now - 30 * 60000)))).orderBy(desc(rooms.updatedAt)).limit(80);
  for (const row of liveRooms) {
    try {
      const state = JSON.parse(row.state);
      for (const p of state.players ?? []) {
        if (!p.isBot && !p.left && wanted.has(p.key))
          playingKeys.add(p.key);
      }
    } catch {}
    if (playingKeys.size >= wanted.size)
      break;
  }
  return profiles.map((p) => ({
    publicId: p.publicId,
    name: p.name,
    avatar: p.avatar,
    avatarUrl: p.avatarKey ? urls.get(p.avatarKey) ?? null : null,
    level: levelByKey.get(p.identityKey) ?? 1,
    online: now - p.lastSeenAt.getTime() < 45000,
    inGame: playingKeys.has(p.identityKey),
    lastSeenAt: p.lastSeenAt.getTime()
  }));
}
var RESTORE_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;
async function restoreSavedFriends(ctx, me, myProfile, saved) {
  if (saved.length === 0)
    return;
  const db = ctx.db();
  const now = new Date;
  const freshProfile = now.getTime() - myProfile.createdAt.getTime() < RESTORE_WINDOW_MS;
  const seen = new Set;
  for (const entry of saved) {
    const publicId = entry.publicId.trim().toUpperCase();
    if (!/^[A-Z0-9]{4,20}$/.test(publicId))
      continue;
    if (publicId === myProfile.publicId || seen.has(publicId))
      continue;
    seen.add(publicId);
    let profile = (await db.select().from(playerProfiles).where(eq(playerProfiles.publicId, publicId)).limit(1))[0];
    if (!profile) {
      if (!freshProfile)
        continue;
      const placeholderKey = `${SAVED_PLACEHOLDER_PREFIX}${publicId}`;
      await db.insert(playerProfiles).values({
        identityKey: placeholderKey,
        publicId,
        name: entry.name.trim().slice(0, 24) || "খেলোয়াড়",
        avatar: entry.avatar.slice(0, 8) || "\uD83E\uDD8A",
        avatarKey: null,
        lastSeenAt: new Date(0),
        createdAt: now,
        updatedAt: now
      }).onConflictDoNothing();
      profile = (await db.select().from(playerProfiles).where(eq(playerProfiles.publicId, publicId)).limit(1))[0];
      if (!profile)
        continue;
    }
    const otherKey = profile.identityKey;
    if (otherKey === me)
      continue;
    const rows = await db.select().from(friendships).where(or(and(eq(friendships.requesterKey, me), eq(friendships.addresseeKey, otherKey)), and(eq(friendships.requesterKey, otherKey), eq(friendships.addresseeKey, me)))).limit(1);
    const row = rows[0];
    if (!row) {
      if (!freshProfile)
        continue;
      await db.insert(friendships).values({
        requesterKey: me,
        addresseeKey: otherKey,
        status: "pending",
        createdAt: now,
        updatedAt: now
      });
    } else if (row.status === "pending" && row.addresseeKey === me) {
      await db.update(friendships).set({ status: "accepted", updatedAt: now }).where(eq(friendships.id, row.id));
    }
  }
}
async function joinRoomInternal(ctx, me, code, name, avatar, avatarKey, asGuest) {
  const { row, state } = await loadRoom(ctx, code);
  if (state.removedKeys.includes(me))
    throw new Error("হোস্ট তোমাকে এই রুম থেকে সরিয়ে দিয়েছে — এই রুমে আর ঢোকা যাবে না");
  const photoKey = await validAvatarKey(ctx, avatarKey);
  const profile = await upsertProfile(ctx, me, name, avatar, photoKey);
  const effectivePhotoKey = photoKey ?? profile.avatarKey ?? null;
  const existing = state.players.find((p) => p.key === me);
  if (existing) {
    existing.name = name;
    existing.avatar = avatar;
    existing.avatarKey = effectivePhotoKey;
    existing.left = false;
  } else if (!asGuest && state.phase !== "playing" && state.players.length < state.settings.maxPlayers) {
    state.spectators = state.spectators.filter((s) => s.key !== me);
    state.players.push({
      key: me,
      name,
      avatar,
      avatarKey: effectivePhotoKey,
      isBot: false,
      left: false,
      hand: [],
      score: 0,
      wins: 0,
      unoArmed: false,
      unoSettled: false,
      shareHandWithPlaced: false,
      place: null,
      roundPoints: 0
    });
    emit(state, "join", `${name} রুমে ঢুকল`, state.players.length - 1, null);
  } else {
    const spec = state.spectators.find((s) => s.key === me);
    if (spec) {
      spec.name = name;
      spec.avatar = avatar;
      spec.avatarKey = effectivePhotoKey;
    } else {
      if (state.spectators.length >= 20)
        throw new Error("দর্শক ভরে গেছে — একটু পরে আবার চেষ্টা করো");
      state.spectators.push({ key: me, name, avatar, avatarKey: effectivePhotoKey });
    }
  }
  await saveRoom(ctx, row, state);
  return { code: row.code, room: await roomView(ctx, row, state, me) };
}
async function rateLimitMessage(ctx, roomId, senderKey, kind, gapMs) {
  const db = ctx.db();
  const last = await db.select({ createdAt: messages.createdAt }).from(messages).where(and(eq(messages.roomId, roomId), eq(messages.senderKey, senderKey), eq(messages.kind, kind))).orderBy(desc(messages.id)).limit(1);
  const at = last[0]?.createdAt.getTime() ?? 0;
  if (Date.now() - at < gapMs)
    throw new Error("একটু ধীরে — পরেরটা এক সেকেন্ড পরে পাঠাও");
}
var USERNAME_RE = /^[A-Za-z0-9_.-]{3,20}$/;
var PBKDF2_ITERATIONS = 150000;
function bytesToBase64(bytes) {
  let binary = "";
  for (const byte of bytes)
    binary += String.fromCharCode(byte);
  return btoa(binary);
}
function base64ToBytes(value) {
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0;i < binary.length; i++)
    bytes[i] = binary.charCodeAt(i);
  return bytes;
}
async function pbkdf2(password, salt, iterations) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(password), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt, iterations }, key, 256);
  return new Uint8Array(bits);
}
async function hashPassword(password) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const hash = await pbkdf2(password, salt, PBKDF2_ITERATIONS);
  return `pbkdf2$${PBKDF2_ITERATIONS}$${bytesToBase64(salt)}$${bytesToBase64(hash)}`;
}
async function verifyPassword(password, stored) {
  const parts = stored.split("$");
  if (parts.length !== 4 || parts[0] !== "pbkdf2")
    return false;
  const iterations = Number(parts[1]);
  if (!Number.isInteger(iterations) || iterations < 1)
    return false;
  let salt;
  let expected;
  try {
    salt = base64ToBytes(parts[2] ?? "");
    expected = base64ToBytes(parts[3] ?? "");
  } catch {
    return false;
  }
  const actual = await pbkdf2(password, salt, iterations);
  if (actual.length !== expected.length)
    return false;
  let diff = 0;
  for (let i = 0;i < actual.length; i++)
    diff |= (actual[i] ?? 0) ^ (expected[i] ?? 0);
  return diff === 0;
}
function checkedUsername(raw) {
  const username = raw.trim();
  if (!USERNAME_RE.test(username))
    throw new Error("Username ৩–২০ অক্ষরের হবে — শুধু English letter, number, _ . - চলবে (space নয়)");
  return { username, key: username.toLowerCase() };
}
var Actions = {
  getTrophyShelf: defineAction({
    description: "Returns the caller's tournament trophies, champion count and season rank.",
    request: object({ clientKey }),
    response: object({
      trophies: array(object({
        title: string2(),
        code: string2(),
        points: number2(),
        at: number2()
      })),
      championCount: number2(),
      points: number2(),
      rank: number2().nullable(),
      totalPlayers: number2(),
      season: string2()
    }),
    async handler(ctx, args) {
      const me = identityKey(ctx, args.clientKey);
      const db = ctx.db();
      const rows = await db.select().from(tournamentTrophies).where(eq(tournamentTrophies.identityKey, me)).orderBy(desc(tournamentTrophies.createdAt)).limit(50);
      const allStats = await db.select().from(playerStats).orderBy(desc(playerStats.points));
      const myIndex = allStats.findIndex((r) => r.identityKey === me);
      const nowDhaka = new Date(new Date().toLocaleString("en-US", { timeZone: "Asia/Dhaka" }));
      const season = `${nowDhaka.getFullYear()}-${String(nowDhaka.getMonth() + 1).padStart(2, "0")}`;
      return {
        trophies: rows.map((r) => ({
          title: r.title,
          code: r.tournamentCode,
          points: r.points,
          at: r.createdAt.getTime()
        })),
        championCount: rows.length,
        points: myIndex >= 0 ? allStats[myIndex]?.points ?? 0 : 0,
        rank: myIndex >= 0 ? myIndex + 1 : null,
        totalPlayers: allStats.length,
        season
      };
    }
  }),
  getMyProfile: defineAction({
    description: "Returns the caller's full profile for the profile page: name, photo, public ID, lifetime stats and level, leaderboard rank, tournament trophies, season, and recent daily results.",
    request: object({ clientKey }),
    response: object({
      name: string2(),
      avatar: string2(),
      avatarUrl: string2().nullable(),
      publicId: string2().nullable(),
      wins: number2(),
      games: number2(),
      points: number2(),
      level: levelSchema,
      rank: number2().nullable(),
      totalPlayers: number2(),
      trophies: array(object({ title: string2(), points: number2(), at: number2() })),
      championCount: number2(),
      season: string2(),
      recentDays: array(object({
        day: string2(),
        wins: number2(),
        games: number2(),
        points: number2()
      }))
    }),
    async handler(ctx, args) {
      const me = identityKey(ctx, args.clientKey);
      const db = ctx.db();
      const profile = (await db.select().from(playerProfiles).where(eq(playerProfiles.identityKey, me)).limit(1))[0];
      const statsRow = (await db.select().from(playerStats).where(eq(playerStats.identityKey, me)).limit(1))[0];
      const stats = publicStats(statsRow);
      const allStats = await db.select().from(playerStats).orderBy(desc(playerStats.points));
      const myIndex = allStats.findIndex((r) => r.identityKey === me);
      const trophyRows = await db.select().from(tournamentTrophies).where(eq(tournamentTrophies.identityKey, me)).orderBy(desc(tournamentTrophies.createdAt)).limit(12);
      const daily = await db.select().from(dailyStats).where(eq(dailyStats.identityKey, me)).orderBy(desc(dailyStats.day)).limit(10);
      const urls = await avatarUrls(ctx, [profile?.avatarKey ?? null]);
      const nowDhaka = new Date(new Date().toLocaleString("en-US", { timeZone: "Asia/Dhaka" }));
      return {
        name: profile?.name ?? statsRow?.name ?? "",
        avatar: profile?.avatar ?? statsRow?.avatar ?? "\uD83E\uDD8A",
        avatarUrl: profile?.avatarKey ? urls.get(profile.avatarKey) ?? null : null,
        publicId: profile?.publicId ?? null,
        wins: stats.wins,
        games: stats.games,
        points: stats.points,
        level: stats.level,
        rank: myIndex >= 0 ? myIndex + 1 : null,
        totalPlayers: allStats.length,
        trophies: trophyRows.map((r) => ({
          title: r.title,
          points: r.points,
          at: r.createdAt.getTime()
        })),
        championCount: trophyRows.length,
        season: `${nowDhaka.getFullYear()}-${String(nowDhaka.getMonth() + 1).padStart(2, "0")}`,
        recentDays: daily.map((d) => ({
          day: d.day,
          wins: d.wins,
          games: d.games,
          points: d.points
        }))
      };
    }
  }),
  listWatchableRooms: defineAction({
    description: "Lists public UNO rooms currently playing that anyone can spectate.",
    request: object({ clientKey }),
    response: object({
      rooms: array(object({
        code: string2(),
        hostName: string2(),
        playerCount: number2(),
        spectators: number2(),
        round: number2()
      }))
    }),
    async handler(ctx, args) {
      const me = identityKey(ctx, args.clientKey);
      const db = ctx.db();
      const rows = await db.select().from(rooms).orderBy(desc(rooms.updatedAt)).limit(80);
      const rooms2 = [];
      for (const row of rows) {
        if (rooms2.length >= 8)
          break;
        let state;
        try {
          state = JSON.parse(row.state);
        } catch {
          continue;
        }
        if (!Array.isArray(state.players) || !state.settings)
          continue;
        if (state.phase !== "playing" || !state.settings.isPublic)
          continue;
        if (state.players.some((pl) => pl.key === me))
          continue;
        const host = state.players.find((pl) => pl.key === row.hostKey);
        rooms2.push({
          code: row.code,
          hostName: host?.name ?? "—",
          playerCount: state.players.length,
          spectators: Array.isArray(state.spectators) ? state.spectators.length : 0,
          round: typeof state.round === "number" ? state.round : 1
        });
      }
      return { rooms: rooms2 };
    }
  }),
  listLobby: defineAction({
    description: "Lists public UNO rooms, the caller's own rooms, and the leaderboard.",
    request: object({ clientKey }),
    response: object({
      rooms: array(object({
        code: string2(),
        hostName: string2(),
        playerCount: number2(),
        maxPlayers: number2(),
        phase: string2(),
        isPublic: boolean2(),
        cardsPerPlayer: number2(),
        mine: boolean2(),
        updatedAt: number2()
      })),
      leaderboard: array(object({
        name: string2(),
        avatar: string2(),
        avatarUrl: string2().nullable(),
        wins: number2(),
        games: number2(),
        points: number2(),
        level: number2(),
        publicId: string2().nullable(),
        relation: _enum(["me", "friend", "pending_out", "pending_in", "none"])
      })),
      me: object({
        wins: number2(),
        games: number2(),
        abandoned: number2(),
        points: number2(),
        level: levelSchema,
        rank: number2().nullable()
      }),
      dailyLeaderboard: array(object({
        name: string2(),
        avatar: string2(),
        avatarUrl: string2().nullable(),
        wins: number2(),
        games: number2(),
        points: number2(),
        publicId: string2().nullable(),
        relation: _enum(["me", "friend", "pending_out", "pending_in", "none"])
      })),
      dailyMe: object({
        wins: number2(),
        games: number2(),
        points: number2(),
        rank: number2().nullable()
      }),
      tournaments: array(object({
        code: string2(),
        name: string2(),
        size: number2(),
        phase: string2(),
        entrantCount: number2(),
        mine: boolean2(),
        championName: string2().nullable()
      }))
    }),
    async handler(ctx, args) {
      const me = identityKey(ctx, args.clientKey);
      const db = ctx.db();
      const rows = await db.select().from(rooms).orderBy(desc(rooms.updatedAt)).limit(80);
      const rooms2 = [];
      let mineCount = 0;
      let publicCount = 0;
      for (const row of rows) {
        let state;
        try {
          state = JSON.parse(row.state);
        } catch {
          continue;
        }
        if (!Array.isArray(state.players) || !state.settings)
          continue;
        const maxPlayers = typeof state.settings.maxPlayers === "number" ? state.settings.maxPlayers : 4;
        const mine = state.players.some((p) => p.key === me) || row.hostKey === me;
        const joinable = state.phase !== "playing" && state.players.length < maxPlayers;
        if (!mine && !(state.settings.isPublic && joinable))
          continue;
        if (mine && mineCount >= 2)
          continue;
        if (!mine && publicCount >= 2)
          continue;
        if (mine)
          mineCount += 1;
        else
          publicCount += 1;
        const host = state.players.find((p) => p.key === row.hostKey);
        rooms2.push({
          code: row.code,
          hostName: host?.name ?? "—",
          playerCount: state.players.length,
          maxPlayers,
          phase: state.phase ?? "lobby",
          isPublic: !!state.settings.isPublic,
          cardsPerPlayer: typeof state.settings.cardsPerPlayer === "number" ? state.settings.cardsPerPlayer : 8,
          mine,
          updatedAt: row.updatedAt.getTime()
        });
        if (mineCount >= 2 && publicCount >= 2)
          break;
      }
      const picked = [];
      for (const r of [rooms2.find((x) => x.mine), rooms2.find((x) => !x.mine)]) {
        if (r && !picked.includes(r))
          picked.push(r);
      }
      for (const r of rooms2) {
        if (picked.length >= 2)
          break;
        if (!picked.includes(r))
          picked.push(r);
      }
      picked.sort((a, b) => b.updatedAt - a.updatedAt);
      rooms2.splice(0, rooms2.length, ...picked);
      const stats = await db.select().from(playerStats).orderBy(desc(playerStats.wins), desc(playerStats.points)).limit(15);
      const dailyRows = await db.select().from(dailyStats).where(eq(dailyStats.day, dhakaDay())).orderBy(desc(dailyStats.wins), desc(dailyStats.points)).limit(15);
      const myDaily = dailyRows.find((r) => r.identityKey === me) ?? (await db.select().from(dailyStats).where(and(eq(dailyStats.identityKey, me), eq(dailyStats.day, dhakaDay()))).limit(1))[0];
      const myDailyRank = myDaily ? ((await db.select({ n: count() }).from(dailyStats).where(and(eq(dailyStats.day, dhakaDay()), or(gt(dailyStats.wins, myDaily.wins), and(eq(dailyStats.wins, myDaily.wins), gt(dailyStats.points, myDaily.points))))))[0]?.n ?? 0) + 1 : null;
      const urls = await avatarUrls(ctx, [
        ...stats.map((s) => s.avatarKey),
        ...dailyRows.map((s) => s.avatarKey)
      ]);
      const myStatRows = await db.select().from(playerStats).where(eq(playerStats.identityKey, me)).limit(1);
      const myStats = myStatRows[0];
      const myRank = myStats ? ((await db.select({ n: count() }).from(playerStats).where(or(gt(playerStats.wins, myStats.wins), and(eq(playerStats.wins, myStats.wins), gt(playerStats.points, myStats.points)))))[0]?.n ?? 0) + 1 : null;
      const tRows = await db.select().from(tournaments).orderBy(desc(tournaments.updatedAt)).limit(20);
      const tournaments2 = [];
      for (const t of tRows) {
        let ts;
        try {
          ts = JSON.parse(t.state);
        } catch {
          continue;
        }
        if (!Array.isArray(ts.entrants))
          continue;
        const mine = ts.entrants.some((e) => e.key === me) || t.hostKey === me;
        if (!mine && ts.phase !== "open")
          continue;
        tournaments2.push({
          code: t.code,
          name: ts.name ?? "টুর্নামেন্ট",
          size: typeof ts.size === "number" ? ts.size : 4,
          phase: ts.phase ?? "open",
          entrantCount: ts.entrants.length,
          mine,
          championName: ts.champion !== null && ts.champion !== undefined ? ts.entrants[ts.champion]?.name ?? null : null
        });
        if (tournaments2.length >= 10)
          break;
      }
      const lbKeys = [
        ...new Set([
          ...stats.map((s) => s.identityKey),
          ...dailyRows.map((s) => s.identityKey)
        ])
      ];
      const lbProfiles = lbKeys.length ? await db.select().from(playerProfiles).where(inArray(playerProfiles.identityKey, lbKeys)) : [];
      const lbPublicId = new Map(lbProfiles.map((p) => [p.identityKey, p.publicId]));
      const lbRelations = await relationsFor(ctx, me, lbKeys);
      return {
        rooms: rooms2,
        leaderboard: stats.map((s) => ({
          name: s.name,
          avatar: s.avatar,
          avatarUrl: s.avatarKey ? urls.get(s.avatarKey) ?? null : null,
          wins: s.wins,
          games: s.games,
          points: s.points,
          level: levelInfo(s.wins, s.games, s.points).level,
          publicId: lbPublicId.get(s.identityKey) ?? null,
          relation: s.identityKey === me ? "me" : lbRelations.get(s.identityKey) ?? "none"
        })),
        dailyLeaderboard: dailyRows.map((s) => ({
          name: s.name,
          avatar: s.avatar,
          avatarUrl: s.avatarKey ? urls.get(s.avatarKey) ?? null : null,
          wins: s.wins,
          games: s.games,
          points: s.points,
          publicId: lbPublicId.get(s.identityKey) ?? null,
          relation: s.identityKey === me ? "me" : lbRelations.get(s.identityKey) ?? "none"
        })),
        dailyMe: {
          wins: myDaily?.wins ?? 0,
          games: myDaily?.games ?? 0,
          points: myDaily?.points ?? 0,
          rank: myDailyRank
        },
        me: {
          wins: myStats?.wins ?? 0,
          games: myStats?.games ?? 0,
          abandoned: myStats?.abandoned ?? 0,
          points: myStats?.points ?? 0,
          level: levelInfo(myStats?.wins ?? 0, myStats?.games ?? 0, myStats?.points ?? 0),
          rank: myRank
        },
        tournaments: tournaments2
      };
    }
  }),
  createRoom: defineAction({
    description: "Creates a UNO room with the chosen settings, optionally adding bots and starting immediately.",
    request: object({
      clientKey,
      name: nameInput,
      avatar: avatarInput,
      avatarKey: avatarKeyInput,
      settings: settingsInput,
      bots: number2().int().min(0).max(3).default(0),
      autoStart: boolean2().default(false)
    }),
    response: object({ code: string2(), room: roomViewSchema }),
    async handler(ctx, args) {
      await requireAccount(ctx, args.clientKey);
      const me = identityKey(ctx, args.clientKey);
      const db = ctx.db();
      const cutoff = new Date(Date.now() - 7 * 24 * 3600 * 1000);
      const stale = await db.select({ id: rooms.id, code: rooms.code }).from(rooms).where(lt(rooms.updatedAt, cutoff));
      for (const s of stale) {
        await db.delete(messages).where(eq(messages.roomId, s.id));
        await db.delete(voiceSignals).where(eq(voiceSignals.roomCode, s.code));
        await db.delete(rooms).where(eq(rooms.id, s.id));
      }
      await db.delete(tournaments).where(lt(tournaments.updatedAt, cutoff));
      const photoKey = await validAvatarKey(ctx, args.avatarKey);
      const profile = await upsertProfile(ctx, me, args.name, args.avatar, photoKey);
      const state = newState(args.settings);
      state.players.push({
        key: me,
        name: args.name,
        avatar: args.avatar,
        avatarKey: photoKey ?? profile.avatarKey ?? null,
        isBot: false,
        left: false,
        hand: [],
        score: 0,
        wins: 0,
        unoArmed: false,
        unoSettled: false,
        shareHandWithPlaced: false,
        place: null,
        roundPoints: 0
      });
      const botCount = Math.min(args.bots, args.settings.maxPlayers - 1);
      for (let i = 0;i < botCount; i++)
        addBot(state);
      if (args.autoStart && state.players.length >= 2)
        startRound(state);
      let row;
      for (let attempt = 0;attempt < 8 && !row; attempt++) {
        const inserted = await db.insert(rooms).values({
          code: makeCode(),
          hostKey: me,
          phase: state.phase,
          isPublic: args.settings.isPublic ? 1 : 0,
          state: JSON.stringify(state)
        }).onConflictDoNothing().returning();
        row = inserted[0];
      }
      if (!row)
        throw new Error("রুম তৈরি করা গেল না, আবার চেষ্টা করো");
      await saveRoom(ctx, row, state);
      return { code: row.code, room: await roomView(ctx, row, state, me) };
    }
  }),
  joinRoom: defineAction({
    description: "Joins a UNO room by code as a player if a seat is free, otherwise as a spectator; asGuest joins explicitly as a guest spectator without taking a seat. Reconnects existing players.",
    request: object({
      clientKey,
      code: codeInput,
      name: nameInput,
      avatar: avatarInput,
      avatarKey: avatarKeyInput,
      asGuest: boolean2().default(false)
    }),
    response: object({ code: string2(), room: roomViewSchema }),
    async handler(ctx, args) {
      await requireAccount(ctx, args.clientKey);
      const me = identityKey(ctx, args.clientKey);
      return joinRoomInternal(ctx, me, args.code, args.name, args.avatar, args.avatarKey, args.asGuest);
    }
  }),
  getRoom: defineAction({
    description: "Returns the sanitized room view: the caller's own hand and public table state.",
    request: object({ clientKey, code: codeInput }),
    response: object({ room: roomViewSchema.nullable() }),
    async handler(ctx, args) {
      const me = identityKey(ctx, args.clientKey);
      try {
        const loaded = await loadRoom(ctx, args.code);
        if (markTournamentEntered(loaded.state, me)) {
          try {
            await saveRoom(ctx, loaded.row, loaded.state);
          } catch {
            const fresh = await loadRoom(ctx, args.code);
            return { room: await roomView(ctx, fresh.row, fresh.state, me) };
          }
        }
        const turnPlayer = loaded.state.players[loaded.state.turn];
        if (loaded.state.phase === "playing" && loaded.state.turnDeadline !== null && Date.now() > loaded.state.turnDeadline && turnPlayer && !botControlled(loaded.state, turnPlayer)) {
          applyTimeout(loaded.state);
          try {
            await saveRoom(ctx, loaded.row, loaded.state);
          } catch {
            const fresh = await loadRoom(ctx, args.code);
            return { room: await roomView(ctx, fresh.row, fresh.state, me) };
          }
        }
        return { room: await roomView(ctx, loaded.row, loaded.state, me) };
      } catch (e) {
        if (e instanceof Error && e.message.startsWith("রুম পাওয়া যায়নি"))
          return { room: null };
        throw e;
      }
    }
  }),
  updateSettings: defineAction({
    description: "Host updates room settings while in the lobby.",
    request: object({ clientKey, code: codeInput, settings: settingsInput }),
    response: object({ room: roomViewSchema }),
    async handler(ctx, args) {
      await requireAccount(ctx, args.clientKey);
      const me = identityKey(ctx, args.clientKey);
      const { row, state } = await loadRoom(ctx, args.code);
      requireHost(row, me);
      if (state.tournament)
        throw new Error("টুর্নামেন্ট ম্যাচের সেটিং বদলানো যাবে না");
      if (state.phase === "playing")
        throw new Error("খেলা চলাকালীন সেটিং বদলানো যাবে না");
      if (args.settings.maxPlayers < state.players.length)
        throw new Error("খেলোয়াড় সংখ্যার চেয়ে কম সিট রাখা যাবে না");
      state.settings = args.settings;
      await saveRoom(ctx, row, state);
      return { room: await roomView(ctx, row, state, me) };
    }
  }),
  removePlayer: defineAction({
    description: "Host removes a player from a seat; mid-game in a friend room the seat is skipped (no bot), in a bot room a bot takes over.",
    request: object({ clientKey, code: codeInput, seat: number2().int().min(0).max(3) }),
    response: object({ room: roomViewSchema }),
    async handler(ctx, args) {
      await requireAccount(ctx, args.clientKey);
      const me = identityKey(ctx, args.clientKey);
      const { row, state } = await loadRoom(ctx, args.code);
      requireHost(row, me);
      if (state.tournament)
        throw new Error("টুর্নামেন্ট ম্যাচে খেলোয়াড় সরানো যাবে না");
      const target = state.players[args.seat];
      if (!target)
        throw new Error("এই সিটে কেউ নেই");
      if (target.key === me)
        throw new Error("নিজেকে সরানো যাবে না");
      if (!target.isBot && !state.removedKeys.includes(target.key))
        state.removedKeys.push(target.key);
      if (state.phase === "playing") {
        target.left = true;
        emit(state, "removed", humanOnlyRoom(state) ? `${target.name}-কে মাঝপথে সরিয়ে দেওয়া হলো (abandoned হিসেবে রেকর্ড হলো)` : `${target.name}-কে মাঝপথে সরিয়ে দেওয়া হলো — সিট বট চালাবে (abandoned হিসেবে রেকর্ড হলো)`, args.seat, null);
        settleLeftSeats(state);
      } else {
        splicePlayer(state, args.seat);
        emit(state, "leave", `${target.name} সরিয়ে দেওয়া হলো`, args.seat, null);
      }
      await saveRoom(ctx, row, state);
      return { room: await roomView(ctx, row, state, me) };
    }
  }),
  startGame: defineAction({
    description: "Host starts a round; needs 2 to 4 players.",
    request: object({ clientKey, code: codeInput }),
    response: object({ room: roomViewSchema }),
    async handler(ctx, args) {
      await requireAccount(ctx, args.clientKey);
      const me = identityKey(ctx, args.clientKey);
      const { row, state } = await loadRoom(ctx, args.code);
      requireHost(row, me);
      if (state.tournament)
        throw new Error("টুর্নামেন্ট ম্যাচ নিজে নিজেই শুরু হয় — টুর্নামেন্ট পেজে ফিরে যাও");
      if (state.phase === "playing")
        throw new Error("খেলা ইতিমধ্যে চলছে");
      if (state.players.filter((p) => p.isBot || !p.left).length < 2)
        throw new Error("কমপক্ষে ২ জন লাগবে — কোড দিয়ে বন্ধু ডাকো");
      startRound(state);
      await saveRoom(ctx, row, state);
      return { room: await roomView(ctx, row, state, me) };
    }
  }),
  voteRematch: defineAction({
    description: "Votes for (or withdraws a vote for) a rematch after a finished round. When a majority of the human players still at the table have voted, the next round starts immediately for everyone.",
    request: object({ clientKey, code: codeInput }),
    response: object({ room: roomViewSchema }),
    async handler(ctx, args) {
      await requireAccount(ctx, args.clientKey);
      const me = identityKey(ctx, args.clientKey);
      const { row, state } = await loadRoom(ctx, args.code);
      if (state.tournament)
        throw new Error("টুর্নামেন্ট ম্যাচে rematch ভোট নেই — টুর্নামেন্ট পেজে ফিরে যাও");
      if (state.phase !== "finished")
        throw new Error("রাউন্ড শেষ হলেই rematch ভোট দেওয়া যাবে");
      const seat = state.players.findIndex((pl) => pl.key === me);
      const player = seat >= 0 ? state.players[seat] : undefined;
      if (!player || player.isBot)
        throw new Error("শুধু এই রুমের খেলোয়াড়রাই rematch ভোট দিতে পারবে");
      if (player.left)
        throw new Error("তুমি রুম ছেড়ে গিয়েছিলে — আগে আবার খেলায় ফিরো");
      state.rematchVotes = Array.isArray(state.rematchVotes) ? state.rematchVotes : [];
      if (state.rematchVotes.includes(seat)) {
        state.rematchVotes = state.rematchVotes.filter((v) => v !== seat);
      } else {
        state.rematchVotes.push(seat);
        const info = rematchInfo(state, me);
        if (info.votes.length >= info.needed) {
          if (state.players.filter((pl) => pl.isBot || !pl.left).length < 2)
            throw new Error("কমপক্ষে ২ জন লাগবে — কোড দিয়ে বন্ধু ডাকো");
          emit(state, "rematch", `Rematch ভোট পাস (${info.votes.length}/${info.humanCount}) — আবার খেলা শুরু!`, seat, null);
          startRound(state);
        }
      }
      await saveRoom(ctx, row, state);
      return { room: await roomView(ctx, row, state, me) };
    }
  }),
  setShareHand: defineAction({
    description: "Grants or revokes the caller's permission for already-placed (finished, watch-only) players to see the caller's hand face-up while the caller keeps playing for the next place. Only the player themselves can change it; spectators never see the hand.",
    request: object({ clientKey, code: codeInput, share: boolean2() }),
    response: object({ room: roomViewSchema }),
    async handler(ctx, args) {
      await requireAccount(ctx, args.clientKey);
      const me = identityKey(ctx, args.clientKey);
      const { row, state } = await loadRoom(ctx, args.code);
      const player = state.players.find((pl) => pl.key === me);
      if (!player || player.isBot)
        throw new Error("শুধু এই রুমের খেলোয়াড়ই নিজের কার্ড দেখার অনুমতি বদলাতে পারবে");
      player.shareHandWithPlaced = args.share;
      await saveRoom(ctx, row, state);
      return { room: await roomView(ctx, row, state, me) };
    }
  }),
  playCard: defineAction({
    description: "Plays a card from the caller's hand, with a chosen color for wild cards. UNO only counts via the callUno button press — playing from 2 cards to 1 without it draws the penalty. With the unoPenaltyOnce rule on that applies only the first time each round (later times need no call); with it off, every 2-to-1 play needs the call.",
    request: object({
      clientKey,
      code: codeInput,
      cardId: string2().min(1).max(40),
      chosenColor: _enum(["R", "Y", "G", "B"]).nullable().default(null),
      uno: boolean2().default(false)
    }),
    response: object({ room: roomViewSchema }),
    async handler(ctx, args) {
      await requireAccount(ctx, args.clientKey);
      const me = identityKey(ctx, args.clientKey);
      const { row, state } = await loadRoom(ctx, args.code);
      if (state.phase !== "playing")
        throw new Error("খেলা চলছে না");
      const seat = state.players.findIndex((p) => p.key === me);
      if (seat < 0)
        throw new Error("তুমি এই রুমের খেলোয়াড় না");
      const player = state.players[seat];
      if (player.left)
        throw new Error("তুমি খেলা ছেড়ে গিয়েছিলে — আগে আবার খেলায় ফিরো");
      const card = player.hand.find((c) => c.id === args.cardId);
      if (!card)
        throw new Error("এই কার্ড তোমার হাতে নেই");
      if (seat !== state.turn)
        throw new Error("এখন তোমার চাল না — শুধু যার পালা সেই খেলবে");
      if (!canPlay(state, card, player.hand)) {
        if (state.pendingDraw > 0 && state.pendingKind === "D" && card.v === "W4")
          throw new Error("Wild +4 দিয়ে +2 ঠেকানো যাবে না! শুধু +2 কার্ড দাও, না থাকলে কার্ড তোলো");
        if (state.pendingDraw > 0 && state.pendingKind === "W4" && card.v === "D")
          throw new Error("+2 দিয়ে Wild +4 ঠেকানো যাবে না! শুধু +4 কার্ড দাও, না থাকলে কার্ড তোলো");
        throw new Error("এই কার্ড এখন খেলা যাবে না");
      }
      if (card.c === "W" && !args.chosenColor)
        throw new Error("রং বেছে নাও");
      applyPlay(state, seat, card, args.chosenColor, false);
      await saveRoom(ctx, row, state);
      return { room: await roomView(ctx, row, state, me) };
    }
  }),
  drawCard: defineAction({
    description: "Draws a card, or accepts a pending +2/+4 penalty.",
    request: object({ clientKey, code: codeInput }),
    response: object({ room: roomViewSchema }),
    async handler(ctx, args) {
      await requireAccount(ctx, args.clientKey);
      const me = identityKey(ctx, args.clientKey);
      const { row, state } = await loadRoom(ctx, args.code);
      const seat = requireTurn(state, me);
      if (state.hasDrawn && state.pendingDraw === 0)
        throw new Error("কার্ড তুলেছ — খেলো অথবা পাস দাও");
      if (state.settings.forcePlay && state.pendingDraw === 0) {
        const player = state.players[seat];
        if (player && player.hand.some((c) => canPlay(state, c, player.hand)))
          throw new Error("মিল কার্ড হাতে আছে — এই নিয়মে কার্ড ফেলতেই হবে, তোলা যাবে না");
      }
      applyDraw(state, seat);
      await saveRoom(ctx, row, state);
      return { room: await roomView(ctx, row, state, me) };
    }
  }),
  passTurn: defineAction({
    description: "Passes after drawing a card.",
    request: object({ clientKey, code: codeInput }),
    response: object({ room: roomViewSchema }),
    async handler(ctx, args) {
      await requireAccount(ctx, args.clientKey);
      const me = identityKey(ctx, args.clientKey);
      const { row, state } = await loadRoom(ctx, args.code);
      const seat = requireTurn(state, me);
      if (!state.hasDrawn)
        throw new Error("আগে কার্ড তোলো");
      if (state.settings.forcePlay) {
        const player = state.players[seat];
        const drawn = player?.hand.find((c) => c.id === state.drawnCardId);
        if (player && drawn && canPlay(state, drawn, player.hand))
          throw new Error("তোলা কার্ডটা মিলেছে — এই নিয়মে ফেলতেই হবে, পাস দেওয়া যাবে না");
      }
      applyPass(state, seat);
      await saveRoom(ctx, row, state);
      return { room: await roomView(ctx, row, state, me) };
    }
  }),
  callUno: defineAction({
    description: "Presses the UNO button at exactly 2 cards; without it, playing down to 1 card draws a penalty back to 3 cards. With the unoPenaltyOnce rule on that applies only the first time each round; with it off, the call is needed every time.",
    request: object({ clientKey, code: codeInput }),
    response: object({ room: roomViewSchema }),
    async handler(ctx, args) {
      await requireAccount(ctx, args.clientKey);
      const me = identityKey(ctx, args.clientKey);
      const { row, state } = await loadRoom(ctx, args.code);
      const seat = state.players.findIndex((p) => p.key === me);
      const player = seat >= 0 ? state.players[seat] : undefined;
      if (!player)
        throw new Error("তুমি এই রুমের খেলোয়াড় না");
      if (state.phase !== "playing")
        throw new Error("খেলা চলছে না");
      if (player.left)
        throw new Error("তুমি খেলা ছেড়ে গিয়েছিলে — আগে আবার খেলায় ফিরো");
      if (player.hand.length !== 2)
        throw new Error(`UNO বাটন শুধু ২ কার্ড বাকি থাকলে চাপা যায় — তোমার হাতে এখন ${player.hand.length} কার্ড`);
      if (player.unoSettled && state.settings.unoPenaltyOnce) {
        return { room: await roomView(ctx, row, state, me) };
      }
      if (!player.unoArmed) {
        player.unoArmed = true;
        emit(state, "uno-call", `${player.name}: UNO! (২ কার্ড বাকি)`, seat, null);
        await saveRoom(ctx, row, state);
      }
      return { room: await roomView(ctx, row, state, me) };
    }
  }),
  advanceBot: defineAction({
    description: "Advances one bot turn, or skips a departed seat in a friend room; guarded by event sequence so duplicate drivers are harmless.",
    request: object({ clientKey, code: codeInput, eventSeq: number2().int().min(0) }),
    response: object({ room: roomViewSchema }),
    async handler(ctx, args) {
      await requireAccount(ctx, args.clientKey);
      const me = identityKey(ctx, args.clientKey);
      const { row, state } = await loadRoom(ctx, args.code);
      const current = state.players[state.turn];
      if (state.phase === "playing" && current && (botControlled(state, current) || current.left) && state.eventSeq === args.eventSeq) {
        if (botControlled(state, current))
          botMove(state);
        else
          settleLeftSeats(state);
        await saveRoom(ctx, row, state);
      }
      return { room: await roomView(ctx, row, state, me) };
    }
  }),
  timeoutTurn: defineAction({
    description: "Resolves an expired turn timer by drawing and passing for the idle player.",
    request: object({ clientKey, code: codeInput, eventSeq: number2().int().min(0) }),
    response: object({ room: roomViewSchema }),
    async handler(ctx, args) {
      await requireAccount(ctx, args.clientKey);
      const me = identityKey(ctx, args.clientKey);
      const { row, state } = await loadRoom(ctx, args.code);
      if (state.phase === "playing" && state.turnDeadline !== null && Date.now() > state.turnDeadline && state.eventSeq === args.eventSeq) {
        applyTimeout(state);
        await saveRoom(ctx, row, state);
      }
      return { room: await roomView(ctx, row, state, me) };
    }
  }),
  sendChat: defineAction({
    description: "Sends a chat message to the room.",
    request: object({ clientKey, code: codeInput, text: string2().trim().min(1).max(300) }),
    response: object({ room: roomViewSchema }),
    async handler(ctx, args) {
      await requireAccount(ctx, args.clientKey);
      const me = identityKey(ctx, args.clientKey);
      const { row, state } = await loadRoom(ctx, args.code);
      const sender = state.players.find((p) => p.key === me) ?? state.spectators.find((s) => s.key === me);
      if (!sender)
        throw new Error("আগে রুমে যোগ দাও");
      await rateLimitMessage(ctx, row.id, me, "chat", 400);
      const db = ctx.db();
      await db.insert(messages).values({
        roomId: row.id,
        senderKey: me,
        name: sender.name,
        avatar: sender.avatar,
        avatarKey: sender.avatarKey ?? null,
        text: args.text,
        kind: "chat"
      });
      ctx.invalidateQueries();
      return { room: await roomView(ctx, row, state, me) };
    }
  }),
  sendReaction: defineAction({
    description: "Sends a floating emoji reaction to the room; spectators also have their own extra emoji set (popcorn, peeking, gasping and friends).",
    request: object({ clientKey, code: codeInput, emoji: _enum(ALL_REACTIONS) }),
    response: object({ room: roomViewSchema }),
    async handler(ctx, args) {
      await requireAccount(ctx, args.clientKey);
      const me = identityKey(ctx, args.clientKey);
      const { row, state } = await loadRoom(ctx, args.code);
      const sender = state.players.find((p) => p.key === me) ?? state.spectators.find((s) => s.key === me);
      if (!sender)
        throw new Error("আগে রুমে যোগ দাও");
      await rateLimitMessage(ctx, row.id, me, "reaction", 900);
      const db = ctx.db();
      await db.insert(messages).values({
        roomId: row.id,
        senderKey: me,
        name: sender.name,
        avatar: sender.avatar,
        avatarKey: sender.avatarKey ?? null,
        text: args.emoji,
        kind: "reaction"
      });
      ctx.invalidateQueries();
      return { room: await roomView(ctx, row, state, me) };
    }
  }),
  sendGif: defineAction({
    description: "Sends one of the built-in animated GIF stickers to the room chat.",
    request: object({ clientKey, code: codeInput, gifId: _enum(GIF_IDS) }),
    response: object({ room: roomViewSchema }),
    async handler(ctx, args) {
      await requireAccount(ctx, args.clientKey);
      const me = identityKey(ctx, args.clientKey);
      const { row, state } = await loadRoom(ctx, args.code);
      const sender = state.players.find((p) => p.key === me) ?? state.spectators.find((s) => s.key === me);
      if (!sender)
        throw new Error("আগে রুমে যোগ দাও");
      await rateLimitMessage(ctx, row.id, me, "gif", 1200);
      const db = ctx.db();
      await db.insert(messages).values({
        roomId: row.id,
        senderKey: me,
        name: sender.name,
        avatar: sender.avatar,
        avatarKey: sender.avatarKey ?? null,
        text: args.gifId,
        kind: "gif"
      });
      ctx.invalidateQueries();
      return { room: await roomView(ctx, row, state, me) };
    }
  }),
  sendVoice: defineAction({
    description: "Sends a recorded voice message (max ~60 seconds) to the room chat, optionally with a voice effect (chipmunk, deep, robot or echo) that listeners hear at playback; the audio is stored as a blob and played back from the chat bubble or the gameplay-screen pop-up.",
    request: object({
      clientKey,
      code: codeInput,
      dataBase64: string2().min(100).max(2400000),
      mimeType: _enum(["audio/webm", "audio/mp4", "audio/ogg", "audio/mpeg"]),
      durationSec: number2().min(0).max(65),
      effect: _enum(VOICE_EFFECTS).optional()
    }),
    response: object({ room: roomViewSchema }),
    async handler(ctx, args) {
      await requireAccount(ctx, args.clientKey);
      const me = identityKey(ctx, args.clientKey);
      const { row, state } = await loadRoom(ctx, args.code);
      const sender = state.players.find((p) => p.key === me) ?? state.spectators.find((s) => s.key === me);
      if (!sender)
        throw new Error("আগে রুমে যোগ দাও");
      await rateLimitMessage(ctx, row.id, me, "voice", 1500);
      let bytes;
      try {
        const binary = atob(args.dataBase64);
        bytes = Uint8Array.from(binary, (ch) => ch.charCodeAt(0));
      } catch {
        throw new Error("ভয়েসটা পড়া গেল না — আবার রেকর্ড করো");
      }
      if (bytes.length < 100 || bytes.length > 1800000)
        throw new Error("ভয়েস মেসেজটা বেশি বড় — ছোট করে রেকর্ড করো");
      const isWebm = bytes[0] === 26 && bytes[1] === 69 && bytes[2] === 223 && bytes[3] === 163;
      const isOgg = bytes[0] === 79 && bytes[1] === 103 && bytes[2] === 103 && bytes[3] === 83;
      const isMp4 = bytes[4] === 102 && bytes[5] === 116 && bytes[6] === 121 && bytes[7] === 112;
      const isMp3 = bytes[0] === 73 && bytes[1] === 68 && bytes[2] === 51 || bytes[0] === 255 && (bytes[1] ?? 0) >= 224;
      const signatureOk = args.mimeType === "audio/webm" ? isWebm : args.mimeType === "audio/ogg" ? isOgg : args.mimeType === "audio/mp4" ? isMp4 : isMp3;
      if (!signatureOk)
        throw new Error("এটা আসল ভয়েস রেকর্ডিং মনে হচ্ছে না — আবার রেকর্ড করো");
      const ext = args.mimeType === "audio/mp4" ? "m4a" : args.mimeType === "audio/ogg" ? "ogg" : args.mimeType === "audio/mpeg" ? "mp3" : "webm";
      const key = `voice/${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}.${ext}`;
      await ctx.blobs.put(key, bytes, { contentType: args.mimeType });
      const db = ctx.db();
      await db.insert(messages).values({
        roomId: row.id,
        senderKey: me,
        name: sender.name,
        avatar: sender.avatar,
        avatarKey: sender.avatarKey ?? null,
        text: JSON.stringify({
          k: key,
          d: Math.round(args.durationSec * 10) / 10,
          e: args.effect ?? "normal"
        }),
        kind: "voice"
      });
      ctx.invalidateQueries();
      return { room: await roomView(ctx, row, state, me) };
    }
  }),
  uploadAvatar: defineAction({
    description: "Uploads the player's real photo as their avatar (stored in blobs); with a room code it updates the player in that room immediately and posts a server message.",
    request: object({
      clientKey,
      code: codeInput.optional(),
      dataBase64: string2().min(100).max(2000000),
      mimeType: _enum(["image/jpeg", "image/png", "image/webp"])
    }),
    response: object({
      avatarKey: string2(),
      avatarUrl: string2(),
      room: roomViewSchema.nullable()
    }),
    async handler(ctx, args) {
      await requireAccount(ctx, args.clientKey);
      const me = identityKey(ctx, args.clientKey);
      let bytes;
      try {
        const binary = atob(args.dataBase64);
        bytes = Uint8Array.from(binary, (ch) => ch.charCodeAt(0));
      } catch {
        throw new Error("ছবিটা পড়া গেল না — অন্য ছবি দিয়ে চেষ্টা করো");
      }
      if (bytes.length < 100 || bytes.length > 1500000)
        throw new Error("ছবিটা বেশি বড় — ছোট ছবি দাও");
      const isJpeg = bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255;
      const isPng = bytes[0] === 137 && bytes[1] === 80 && bytes[2] === 78 && bytes[3] === 71;
      const isWebp = bytes[0] === 82 && bytes[1] === 73 && bytes[2] === 70 && bytes[3] === 70 && bytes[8] === 87 && bytes[9] === 69 && bytes[10] === 66 && bytes[11] === 80;
      const signatureOk = args.mimeType === "image/jpeg" ? isJpeg : args.mimeType === "image/png" ? isPng : isWebp;
      if (!signatureOk)
        throw new Error("এটা আসল ছবি মনে হচ্ছে না — অন্য ছবি দাও");
      const ext = args.mimeType === "image/png" ? "png" : args.mimeType === "image/webp" ? "webp" : "jpg";
      const key = `avatars/${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}.${ext}`;
      await ctx.blobs.put(key, bytes, { contentType: args.mimeType });
      const avatarUrl = await ctx.blobs.getUrl(key);
      const db0 = ctx.db();
      try {
        await db0.insert(playerProfiles).values({
          identityKey: me,
          publicId: deterministicPublicId(me),
          name: "খেলোয়াড়",
          avatar: "\uD83E\uDD8A",
          avatarKey: key
        }).onConflictDoUpdate({
          target: playerProfiles.identityKey,
          set: { avatarKey: key, updatedAt: new Date }
        });
      } catch {
        await db0.update(playerProfiles).set({ avatarKey: key, updatedAt: new Date }).where(eq(playerProfiles.identityKey, me));
      }
      await db0.update(playerStats).set({ avatarKey: key, updatedAt: new Date }).where(eq(playerStats.identityKey, me));
      await db0.update(dailyStats).set({ avatarKey: key, updatedAt: new Date }).where(eq(dailyStats.identityKey, me));
      let room = null;
      if (args.code) {
        const loaded = await loadRoom(ctx, args.code);
        const seat = loaded.state.players.findIndex((p) => p.key === me);
        const player = seat >= 0 ? loaded.state.players[seat] : undefined;
        const spec = loaded.state.spectators.find((s) => s.key === me);
        if (player) {
          player.avatarKey = key;
          emit(loaded.state, "avatar", `${player.name} নিজের ছবি অ্যাভাটার বানাল!`, seat, null);
          await saveRoom(ctx, loaded.row, loaded.state);
        } else if (spec) {
          spec.avatarKey = key;
          await saveRoom(ctx, loaded.row, loaded.state);
        }
        room = await roomView(ctx, loaded.row, loaded.state, me);
      }
      ctx.invalidateQueries();
      return { avatarKey: key, avatarUrl, room };
    }
  }),
  clearAvatar: defineAction({
    description: "Removes the player's uploaded photo avatar, falling back to the emoji avatar.",
    request: object({ clientKey, code: codeInput.optional() }),
    response: object({ room: roomViewSchema.nullable() }),
    async handler(ctx, args) {
      await requireAccount(ctx, args.clientKey);
      const me = identityKey(ctx, args.clientKey);
      const db = ctx.db();
      await db.update(playerProfiles).set({ avatarKey: null, updatedAt: new Date }).where(eq(playerProfiles.identityKey, me));
      await db.update(playerStats).set({ avatarKey: null, updatedAt: new Date }).where(eq(playerStats.identityKey, me));
      await db.update(dailyStats).set({ avatarKey: null, updatedAt: new Date }).where(eq(dailyStats.identityKey, me));
      await db.update(messages).set({ avatarKey: null }).where(eq(messages.senderKey, me));
      let room = null;
      if (args.code) {
        const loaded = await loadRoom(ctx, args.code);
        const player = loaded.state.players.find((p) => p.key === me);
        const spec = loaded.state.spectators.find((s) => s.key === me);
        if (player)
          player.avatarKey = null;
        if (spec)
          spec.avatarKey = null;
        if (player || spec)
          await saveRoom(ctx, loaded.row, loaded.state);
        room = await roomView(ctx, loaded.row, loaded.state, me);
      }
      ctx.invalidateQueries();
      return { room };
    }
  }),
  leaveRoom: defineAction({
    description: "Leaves the room; mid-game in a friend room the seat is skipped (no bot), in a bot room a bot takes over, and host transfers if needed.",
    request: object({ clientKey, code: codeInput }),
    response: object({ ok: literal(true) }),
    async handler(ctx, args) {
      const me = identityKey(ctx, args.clientKey);
      const { row, state } = await loadRoom(ctx, args.code);
      const db = ctx.db();
      state.spectators = state.spectators.filter((s) => s.key !== me);
      const seat = state.players.findIndex((p) => p.key === me);
      if (state.tournament && state.phase === "playing" && seat >= 0) {
        const player = state.players[seat];
        player.left = true;
        const winnerSeat = seat === 0 ? 1 : 0;
        const winner = state.players[winnerSeat];
        emit(state, "abandoned", `${player.name} ম্যাচ ছেড়ে গেল (abandoned) — ${winner?.name ?? "প্রতিপক্ষ"} জিতেছে`, seat, null);
        finishRound(state, winnerSeat);
        await saveRoom(ctx, row, state);
        return { ok: true };
      }
      if (seat >= 0) {
        const player = state.players[seat];
        if (state.phase === "playing") {
          player.left = true;
          emit(state, "abandoned", humanOnlyRoom(state) ? `${player.name} মাঝপথে খেলা ছেড়ে গেল (abandoned)` : `${player.name} মাঝপথে খেলা ছেড়ে গেল (abandoned) — বট চালাবে`, seat, null);
          settleLeftSeats(state);
        } else {
          splicePlayer(state, seat);
          emit(state, "leave", `${player.name} চলে গেল`, seat, null);
        }
      }
      const humans = state.players.filter((p) => !p.isBot && !p.left);
      if (humans.length === 0) {
        const leaver = seat >= 0 ? state.players[seat] : undefined;
        if (state.phase === "playing" && leaver && !leaver.isBot) {
          try {
            await recordAbandoned(ctx, leaver);
          } catch {}
        }
        const deleted = await db.delete(rooms).where(and(eq(rooms.id, row.id), eq(rooms.state, row.state))).returning({ id: rooms.id });
        if (deleted.length === 0)
          throw new Error(CONFLICT_MSG);
        await db.delete(messages).where(eq(messages.roomId, row.id));
        await db.delete(voiceSignals).where(eq(voiceSignals.roomCode, row.code));
        ctx.invalidateQueries();
        return { ok: true };
      }
      await saveRoom(ctx, row, state);
      if (row.hostKey === me) {
        const nextHost = humans[0];
        await db.update(rooms).set({ hostKey: nextHost.key }).where(and(eq(rooms.id, row.id), eq(rooms.state, row.state)));
      }
      return { ok: true };
    }
  }),
  createTournament: defineAction({
    description: "Creates a 2, 3 or 4 player single-elimination UNO tournament; the caller is the first entrant.",
    request: object({
      clientKey,
      name: nameInput,
      avatar: avatarInput,
      avatarKey: avatarKeyInput,
      title: string2().trim().min(1).max(40).default("UNO টুর্নামেন্ট"),
      size: union2([literal(2), literal(3), literal(4)]).default(4),
      bestOf: union2([literal(1), literal(3), literal(5)]).default(3),
      format: _enum(["duel", "ffa"]).default("duel"),
      pointGameWin: number2().int().min(1).max(1000).default(10),
      pointSeriesWin: number2().int().min(0).max(1000).default(15),
      pointChampion: number2().int().min(0).max(1e4).default(100),
      pointStreak2: number2().int().min(0).max(1000).default(5),
      pointStreak3: number2().int().min(0).max(1000).default(10),
      pointComeback: number2().int().min(0).max(1000).default(10),
      pointSweep: number2().int().min(0).max(1000).default(10),
      pointMvp: number2().int().min(0).max(1000).default(10),
      pointPlace2: number2().int().min(0).max(1000).default(5),
      pointPlace3: number2().int().min(0).max(1000).default(2),
      pointPlace4: number2().int().min(0).max(1000).default(0)
    }),
    response: object({ code: string2(), tournament: tournamentViewSchema }),
    async handler(ctx, args) {
      await requireAccount(ctx, args.clientKey);
      await requireAccount(ctx, args.clientKey);
      const me = identityKey(ctx, args.clientKey);
      const db = ctx.db();
      const photoKey = await validAvatarKey(ctx, args.avatarKey);
      const profile = await upsertProfile(ctx, me, args.name, args.avatar, photoKey);
      const t = {
        name: args.title,
        size: args.size,
        phase: "open",
        entrants: [
          {
            key: me,
            name: args.name,
            avatar: args.avatar,
            avatarKey: photoKey ?? profile.avatarKey ?? null,
            isBot: false
          }
        ],
        matches: [],
        champion: null,
        lastBotAdvance: 0,
        bestOf: args.size === 2 ? 5 : args.bestOf,
        format: args.size === 2 ? "duel" : args.format,
        pointRules: {
          gameWin: args.pointGameWin,
          seriesWin: args.pointSeriesWin,
          championBonus: args.pointChampion,
          streak2: args.pointStreak2,
          streak3: args.pointStreak3,
          comeback: args.pointComeback,
          sweep: args.pointSweep,
          mvp: args.pointMvp,
          place2: args.pointPlace2,
          place3: args.pointPlace3,
          place4: args.pointPlace4
        },
        bonusAwarded: false,
        stage: 0
      };
      let row;
      for (let attempt = 0;attempt < 8 && !row; attempt++) {
        const inserted = await db.insert(tournaments).values({
          code: makeCode(),
          hostKey: me,
          phase: t.phase,
          state: JSON.stringify(t)
        }).onConflictDoNothing().returning();
        row = inserted[0];
      }
      if (!row)
        throw new Error("টুর্নামেন্ট তৈরি করা গেল না, আবার চেষ্টা করো");
      ctx.invalidateQueries();
      return { code: row.code, tournament: await tournamentView(ctx, row, t, me) };
    }
  }),
  getTournament: defineAction({
    description: "Returns the tournament bracket and entrants; also advances bot-vs-bot matches a few moves.",
    request: object({ clientKey, code: codeInput }),
    response: object({ tournament: tournamentViewSchema.nullable() }),
    async handler(ctx, args) {
      const me = identityKey(ctx, args.clientKey);
      try {
        const { row, t } = await loadTournament(ctx, args.code);
        try {
          await advanceTournamentBots(ctx, row, t);
        } catch {}
        return { tournament: await tournamentView(ctx, row, t, me) };
      } catch (e) {
        if (e instanceof Error && e.message.startsWith("টুর্নামেন্ট পাওয়া যায়নি"))
          return { tournament: null };
        throw e;
      }
    }
  }),
  joinTournament: defineAction({
    description: "Joins an open tournament as an entrant if a seat is free.",
    request: object({
      clientKey,
      code: codeInput,
      name: nameInput,
      avatar: avatarInput,
      avatarKey: avatarKeyInput
    }),
    response: object({ code: string2(), tournament: tournamentViewSchema }),
    async handler(ctx, args) {
      await requireAccount(ctx, args.clientKey);
      const me = identityKey(ctx, args.clientKey);
      const { row, t } = await loadTournament(ctx, args.code);
      const photoKey = await validAvatarKey(ctx, args.avatarKey);
      const profile = await upsertProfile(ctx, me, args.name, args.avatar, photoKey);
      const effectivePhotoKey = photoKey ?? profile.avatarKey ?? null;
      const existing = t.entrants.find((e) => e.key === me);
      if (existing) {
        existing.name = args.name;
        existing.avatar = args.avatar;
        existing.avatarKey = effectivePhotoKey;
      } else {
        if (t.phase !== "open")
          throw new Error("টুর্নামেন্ট ইতিমধ্যে শুরু হয়ে গেছে");
        if (t.entrants.length >= t.size)
          throw new Error("টুর্নামেন্ট ভরে গেছে");
        t.entrants.push({
          key: me,
          name: args.name,
          avatar: args.avatar,
          avatarKey: effectivePhotoKey,
          isBot: false
        });
      }
      await saveTournament(ctx, row, t);
      return { code: row.code, tournament: await tournamentView(ctx, row, t, me) };
    }
  }),
  addTournamentBot: defineAction({
    description: "Host adds a bot entrant to fill an open tournament seat.",
    request: object({ clientKey, code: codeInput }),
    response: object({ tournament: tournamentViewSchema }),
    async handler(ctx, args) {
      await requireAccount(ctx, args.clientKey);
      const me = identityKey(ctx, args.clientKey);
      const { row, t } = await loadTournament(ctx, args.code);
      if (row.hostKey !== me)
        throw new Error("শুধু হোস্ট বট যোগ করতে পারবে");
      if (t.phase !== "open")
        throw new Error("টুর্নামেন্ট ইতিমধ্যে শুরু হয়ে গেছে");
      if (t.entrants.length >= t.size)
        throw new Error("সব সিট ভরে গেছে");
      const used = new Set(t.entrants.map((e) => e.name));
      const idx = BOT_NAMES.findIndex((n) => !used.has(n));
      const i = idx >= 0 ? idx : t.entrants.length;
      t.entrants.push({
        key: `bot:${Math.random().toString(36).slice(2, 10)}`,
        name: BOT_NAMES[i % BOT_NAMES.length],
        avatar: BOT_AVATARS[i % BOT_AVATARS.length],
        avatarKey: null,
        isBot: true
      });
      await saveTournament(ctx, row, t);
      return { tournament: await tournamentView(ctx, row, t, me) };
    }
  }),
  removeTournamentEntrant: defineAction({
    description: "Host removes a bot or player from an open tournament lobby (e.g. a bot added by mistake).",
    request: object({
      clientKey,
      code: codeInput,
      entrantIndex: number2().int().min(0).max(7)
    }),
    response: object({ tournament: tournamentViewSchema }),
    async handler(ctx, args) {
      await requireAccount(ctx, args.clientKey);
      const me = identityKey(ctx, args.clientKey);
      const { row, t } = await loadTournament(ctx, args.code);
      if (row.hostKey !== me)
        throw new Error("শুধু হোস্ট সরাতে পারবে");
      if (t.phase !== "open")
        throw new Error("টুর্নামেন্ট ইতিমধ্যে শুরু হয়ে গেছে");
      const target = t.entrants[args.entrantIndex];
      if (!target)
        throw new Error("এই সিটে কেউ নেই");
      if (target.key === me)
        throw new Error("নিজেকে সরানো যাবে না");
      t.entrants.splice(args.entrantIndex, 1);
      await saveTournament(ctx, row, t);
      return { tournament: await tournamentView(ctx, row, t, me) };
    }
  }),
  startTournament: defineAction({
    description: "Host starts a full tournament: entrants are shuffled into the bracket.",
    request: object({ clientKey, code: codeInput }),
    response: object({ tournament: tournamentViewSchema }),
    async handler(ctx, args) {
      await requireAccount(ctx, args.clientKey);
      const me = identityKey(ctx, args.clientKey);
      const { row, t } = await loadTournament(ctx, args.code);
      if (row.hostKey !== me)
        throw new Error("শুধু হোস্ট টুর্নামেন্ট শুরু করতে পারবে");
      if (t.phase !== "open")
        throw new Error("টুর্নামেন্ট ইতিমধ্যে শুরু হয়ে গেছে");
      if (t.entrants.length < t.size)
        throw new Error(`আগে সব সিট ভরো (${t.entrants.length}/${t.size}) — বট যোগ করতে পারো`);
      t.entrants = shuffle(t.entrants);
      t.matches = t.format === "ffa" ? [
        {
          id: "ffa0",
          round: 0,
          slot: 0,
          a: 0,
          b: 1,
          winner: null,
          roomCode: null,
          status: "ready",
          winsA: 0,
          winsB: 0,
          stage: 0,
          history: [],
          placements: [],
          powerAll: []
        }
      ] : buildMatches(t.size, t.entrants);
      t.phase = "playing";
      await saveTournament(ctx, row, t);
      try {
        await advanceTournamentBots(ctx, row, t);
      } catch {}
      return { tournament: await tournamentView(ctx, row, t, me) };
    }
  }),
  playTournamentMatch: defineAction({
    description: "Opens the caller's tournament match room (creating it if needed) and returns the room to enter.",
    request: object({ clientKey, code: codeInput, matchId: string2().min(1).max(20) }),
    response: object({ code: string2(), room: roomViewSchema }),
    async handler(ctx, args) {
      await requireAccount(ctx, args.clientKey);
      const me = identityKey(ctx, args.clientKey);
      const { row: tRow, t } = await loadTournament(ctx, args.code);
      const match = t.matches.find((m) => m.id === args.matchId);
      if (!match)
        throw new Error("ম্যাচ পাওয়া যায়নি");
      if (match.status === "done")
        throw new Error("এই ম্যাচ শেষ হয়ে গেছে");
      if (match.a === null || match.b === null)
        throw new Error("প্রতিপক্ষ এখনো ঠিক হয়নি");
      const myEntrant = t.entrants.findIndex((e) => e.key === me);
      if (t.format === "ffa") {
        if (myEntrant < 0 && tRow.hostKey !== me)
          throw new Error("এটা তোমার ম্যাচ না");
        const { row, state } = await ensureFfaRoom(ctx, tRow, t, match);
        if (markTournamentEntered(state, me)) {
          try {
            await saveRoom(ctx, row, state);
          } catch {}
        }
        return { code: row.code, room: await roomView(ctx, row, state, me) };
      }
      if (myEntrant !== match.a && myEntrant !== match.b && tRow.hostKey !== me)
        throw new Error("এটা তোমার ম্যাচ না");
      if (myEntrant !== match.a && myEntrant !== match.b && !match.roomCode)
        throw new Error("ম্যাচ এখনো শুরু হয়নি — খেলোয়াড়রা ঢুকলেই শুরু হবে");
      const { row, state } = await ensureMatchRoom(ctx, tRow, t, match);
      if (markTournamentEntered(state, me)) {
        try {
          await saveRoom(ctx, row, state);
        } catch {}
      }
      return { code: row.code, room: await roomView(ctx, row, state, me) };
    }
  }),
  leaveTournament: defineAction({
    description: "Leaves an open tournament; the host leaving deletes it.",
    request: object({ clientKey, code: codeInput }),
    response: object({ ok: literal(true) }),
    async handler(ctx, args) {
      const me = identityKey(ctx, args.clientKey);
      const { row, t } = await loadTournament(ctx, args.code);
      const db = ctx.db();
      if (row.hostKey === me && t.phase === "open") {
        await db.delete(tournaments).where(eq(tournaments.id, row.id));
        ctx.invalidateQueries();
        return { ok: true };
      }
      if (t.phase !== "open")
        throw new Error("টুর্নামেন্ট চলছে — এখন ছাড়া যাবে না");
      t.entrants = t.entrants.filter((e) => e.key !== me);
      await saveTournament(ctx, row, t);
      return { ok: true };
    }
  }),
  rematchTournament: defineAction({
    description: "Host restarts a finished tournament with the same entrants (rematch after losing).",
    request: object({ clientKey, code: codeInput }),
    response: object({ tournament: tournamentViewSchema }),
    async handler(ctx, args) {
      await requireAccount(ctx, args.clientKey);
      await requireAccount(ctx, args.clientKey);
      const me = identityKey(ctx, args.clientKey);
      const { row, t } = await loadTournament(ctx, args.code);
      if (row.hostKey !== me)
        throw new Error("শুধু হোস্ট rematch শুরু করতে পারবে");
      if (t.phase !== "finished")
        throw new Error("টুর্নামেন্ট শেষ হলেই rematch হবে");
      t.entrants = shuffle(t.entrants);
      t.matches = t.format === "ffa" ? [
        {
          id: "ffa0",
          round: 0,
          slot: 0,
          a: 0,
          b: 1,
          winner: null,
          roomCode: null,
          status: "ready",
          winsA: 0,
          winsB: 0,
          stage: 0,
          history: [],
          placements: [],
          powerAll: []
        }
      ] : buildMatches(t.size, t.entrants);
      t.champion = null;
      t.bonusAwarded = false;
      t.stage = 0;
      t.phase = "playing";
      await saveTournament(ctx, row, t);
      try {
        await advanceTournamentBots(ctx, row, t);
      } catch {}
      return { tournament: await tournamentView(ctx, row, t, me) };
    }
  }),
  voiceSignal: defineAction({
    description: "Relays one WebRTC voice signaling message (offer, answer, ICE, restart request, mic-reset request, presence, leave) to another seat; spectators use seats 100+ and may listen in.",
    request: object({
      clientKey,
      code: codeInput,
      toSeat: number2().int().min(-1).max(119),
      kind: _enum(["offer", "answer", "ice", "restart", "presence", "leave", "bye", "mic-reset"]),
      payload: string2().max(30000).default("")
    }),
    response: object({ ok: literal(true), id: number2() }),
    async handler(ctx, args) {
      const me = identityKey(ctx, args.clientKey);
      const { row, state } = await loadRoom(ctx, args.code);
      const seat = voiceSeatFor(state, me);
      if (seat < 0)
        throw new Error("আগে রুমে যোগ দাও, তারপর ভয়েসে আসো");
      const targetExists = args.toSeat === -1 || (args.toSeat >= 100 ? !!state.spectators[args.toSeat - 100] : !!state.players[args.toSeat]);
      if (!targetExists)
        throw new Error("ওই সিটে কেউ নেই");
      const db = ctx.db();
      const inserted = await db.insert(voiceSignals).values({
        roomCode: row.code,
        fromSeat: seat,
        toSeat: args.toSeat,
        kind: args.kind,
        payload: args.payload
      }).returning();
      const insertedId = inserted[0]?.id ?? 0;
      if (args.kind !== "presence" || insertedId % 50 === 0) {
        await db.delete(voiceSignals).where(and(eq(voiceSignals.roomCode, row.code), lt(voiceSignals.createdAt, new Date(Date.now() - 5 * 60 * 1000))));
      }
      return { ok: true, id: insertedId };
    }
  }),
  voiceSignals: defineAction({
    description: "Polls new voice signaling messages addressed to the caller (offer, answer, ICE, restart, leave) and reports the room's latest signal id so a joining client can skip stale signaling.",
    request: object({
      clientKey,
      code: codeInput,
      sinceId: number2().int().min(0).default(0)
    }),
    response: object({
      mySeat: number2(),
      nextSince: number2(),
      latestId: number2(),
      signals: array(object({
        id: number2(),
        fromSeat: number2(),
        toSeat: number2(),
        kind: string2(),
        payload: string2()
      }))
    }),
    async handler(ctx, args) {
      await requireAccount(ctx, args.clientKey);
      const me = identityKey(ctx, args.clientKey);
      const { row, state } = await loadRoom(ctx, args.code);
      const seat = voiceSeatFor(state, me);
      const db = ctx.db();
      const rows = seat < 0 ? [] : await db.select().from(voiceSignals).where(and(eq(voiceSignals.roomCode, row.code), gt(voiceSignals.id, args.sinceId), ne(voiceSignals.kind, "presence"), ne(voiceSignals.fromSeat, seat), or(eq(voiceSignals.toSeat, seat), eq(voiceSignals.kind, "leave")))).orderBy(voiceSignals.id).limit(200);
      const latestRows = await db.select({ id: voiceSignals.id }).from(voiceSignals).where(eq(voiceSignals.roomCode, row.code)).orderBy(desc(voiceSignals.id)).limit(1);
      return {
        mySeat: seat,
        nextSince: rows.length > 0 ? rows[rows.length - 1]?.id ?? args.sinceId : args.sinceId,
        latestId: latestRows[0]?.id ?? args.sinceId,
        signals: rows.filter((r) => seat >= 0 && r.fromSeat !== seat && r.kind !== "presence" && (r.toSeat === seat || r.kind === "leave")).map((r) => ({
          id: r.id,
          fromSeat: r.fromSeat,
          toSeat: r.toSeat,
          kind: r.kind,
          payload: r.payload
        }))
      };
    }
  }),
  getPushConfig: defineAction({
    description: "Returns the VAPID public key the client needs to subscribe to Web Push invite notifications.",
    request: object({ clientKey }),
    response: object({ vapidPublicKey: string2() }),
    async handler(ctx) {
      const keys = await getVapidKeys(ctx);
      return { vapidPublicKey: keys.publicKey };
    }
  }),
  savePushSubscription: defineAction({
    description: "Saves this device's Web Push subscription so friend invites notify the phone even when the game is closed.",
    request: object({
      clientKey,
      endpoint: string2().url().max(600),
      p256dh: string2().min(20).max(200),
      auth: string2().min(8).max(100)
    }),
    response: object({ ok: boolean2() }),
    async handler(ctx, args) {
      await requireAccount(ctx, args.clientKey);
      const me = identityKey(ctx, args.clientKey);
      if (!isAllowedPushEndpoint(args.endpoint))
        throw new Error("এই ডিভাইসে নোটিফিকেশন চালু করা গেল না");
      const db = ctx.db();
      const existing = await db.select().from(pushSubscriptions).where(eq(pushSubscriptions.endpoint, args.endpoint)).limit(1);
      if (existing[0]) {
        await db.update(pushSubscriptions).set({
          identityKey: me,
          p256dh: args.p256dh,
          auth: args.auth,
          updatedAt: new Date
        }).where(eq(pushSubscriptions.id, existing[0].id));
      } else {
        await db.insert(pushSubscriptions).values({
          identityKey: me,
          endpoint: args.endpoint,
          p256dh: args.p256dh,
          auth: args.auth
        });
      }
      return { ok: true };
    }
  }),
  removePushSubscription: defineAction({
    description: "Removes this device's Web Push subscription.",
    request: object({ clientKey, endpoint: string2().url().max(600) }),
    response: object({ ok: boolean2() }),
    async handler(ctx, args) {
      await requireAccount(ctx, args.clientKey);
      const me = identityKey(ctx, args.clientKey);
      const db = ctx.db();
      await db.delete(pushSubscriptions).where(and(eq(pushSubscriptions.identityKey, me), eq(pushSubscriptions.endpoint, args.endpoint)));
      return { ok: true };
    }
  }),
  saveFcmToken: defineAction({
    description: "Saves the Android app's FCM registration token so friend invites notify the phone even when the game is closed.",
    request: object({
      clientKey,
      token: string2().trim().min(20).max(512).regex(/^[A-Za-z0-9_\-:.]+$/)
    }),
    response: object({ ok: boolean2() }),
    async handler(ctx, args) {
      await requireAccount(ctx, args.clientKey);
      const me = identityKey(ctx, args.clientKey);
      const db = ctx.db();
      const existing = await db.select().from(fcmTokens).where(eq(fcmTokens.token, args.token)).limit(1);
      if (existing[0]) {
        await db.update(fcmTokens).set({ identityKey: me, updatedAt: new Date }).where(eq(fcmTokens.id, existing[0].id));
      } else {
        await db.insert(fcmTokens).values({
          identityKey: me,
          token: args.token,
          platform: "android"
        });
      }
      return { ok: true };
    }
  }),
  removeFcmToken: defineAction({
    description: "Removes the Android app's FCM registration token.",
    request: object({
      clientKey,
      token: string2().trim().min(20).max(512)
    }),
    response: object({ ok: boolean2() }),
    async handler(ctx, args) {
      await requireAccount(ctx, args.clientKey);
      const me = identityKey(ctx, args.clientKey);
      const db = ctx.db();
      await db.delete(fcmTokens).where(and(eq(fcmTokens.identityKey, me), eq(fcmTokens.token, args.token)));
      return { ok: true };
    }
  }),
  keepRenderAwake: defineAction({
    description: "Pings the public Render deployment of this game so the free-tier service never sleeps and players never see Render's APPLICATION LOADING / SERVICE WAKING UP page. Scheduled every 10 minutes; harmless no-op elsewhere.",
    request: object({}),
    response: object({ ok: boolean2(), status: number2() }),
    async handler() {
      try {
        const controller = new AbortController;
        const timer = setTimeout(() => controller.abort(), 25000);
        try {
          const response = await fetch("https://uno-multiplayer-fimr.onrender.com/", { signal: controller.signal });
          return { ok: response.ok, status: response.status };
        } finally {
          clearTimeout(timer);
        }
      } catch {
        return { ok: false, status: 0 };
      }
    }
  }),
  getAccountConfig: defineAction({
    description: "Returns whether Gmail (Google) sign-in is configured on this server, the public OAuth client ID the sign-in button needs, and the Google account linked to this device's identity, if any.",
    request: object({ clientKey }),
    response: object({
      configured: boolean2(),
      clientId: string2().nullable(),
      fcmConfigured: boolean2(),
      isOwner: boolean2(),
      account: object({
        email: string2(),
        name: string2(),
        picture: string2().nullable()
      }).nullable(),
      usernameAccount: object({ username: string2() }).nullable(),
      isGuest: boolean2()
    }),
    async handler(ctx, args) {
      const me = identityKey(ctx, args.clientKey);
      const db = ctx.db();
      const linked = (await db.select().from(googleAccounts).where(eq(googleAccounts.identityKey, me)).limit(1))[0];
      const usernameLinked = (await db.select().from(userAccounts).where(eq(userAccounts.identityKey, me)).limit(1))[0];
      const clientId = await googleClientId(ctx);
      return {
        configured: clientId !== null,
        clientId,
        fcmConfigured: await fcmServiceAccount(ctx) !== null,
        isOwner: ctx.viewer?.isOwner === true,
        account: linked ? { email: linked.email, name: linked.name, picture: linked.picture } : null,
        usernameAccount: usernameLinked ? { username: usernameLinked.username } : null,
        isGuest: me.startsWith("guest:")
      };
    }
  }),
  signInWithGoogle: defineAction({
    description: "Verifies a Google ID token server-side and links that Gmail account to the caller's game identity, or returns the identity the account already owns so this device adopts it (stats/friends/profile follow across devices). Guest data on this device is merged in, never dropped.",
    request: object({
      clientKey,
      idToken: string2().min(50).max(4000)
    }),
    response: object({
      ok: boolean2(),
      adoptClientKey: string2().nullable(),
      account: object({
        email: string2(),
        name: string2(),
        picture: string2().nullable()
      })
    }),
    async handler(ctx, args) {
      const clientId = await googleClientId(ctx);
      if (!clientId)
        throw new Error("এই সার্ভারে Gmail account এখনো চালু হয়নি");
      const me = identityKey(ctx, args.clientKey);
      if (!me.startsWith("guest:"))
        throw new Error("এখানে তুমি আগেই account দিয়ে ঢুকে আছো");
      const claims = await verifyGoogleIdToken(args.idToken, clientId);
      const db = ctx.db();
      const existing = (await db.select().from(googleAccounts).where(eq(googleAccounts.googleSub, claims.sub)).limit(1))[0];
      const account = {
        email: claims.email,
        name: claims.name,
        picture: claims.picture
      };
      if (!existing) {
        await db.delete(googleAccounts).where(eq(googleAccounts.identityKey, me));
        await db.insert(googleAccounts).values({
          googleSub: claims.sub,
          identityKey: me,
          email: claims.email,
          name: claims.name,
          picture: claims.picture
        });
        return { ok: true, adoptClientKey: null, account };
      }
      await db.update(googleAccounts).set({
        email: claims.email,
        name: claims.name,
        picture: claims.picture,
        updatedAt: new Date
      }).where(eq(googleAccounts.googleSub, claims.sub));
      if (existing.identityKey === me)
        return { ok: true, adoptClientKey: null, account };
      await mergeIdentityInto(ctx, me, existing.identityKey);
      const adoptClientKey = existing.identityKey.startsWith("guest:") ? existing.identityKey.slice("guest:".length) : null;
      return { ok: true, adoptClientKey, account };
    }
  }),
  unlinkGoogleAccount: defineAction({
    description: "Removes the Gmail account link from this device's identity. Game data stays on this device; signing in again later re-links it.",
    request: object({ clientKey }),
    response: object({ ok: boolean2() }),
    async handler(ctx, args) {
      const me = identityKey(ctx, args.clientKey);
      const db = ctx.db();
      await db.delete(googleAccounts).where(eq(googleAccounts.identityKey, me));
      return { ok: true };
    }
  }),
  createUsernameAccount: defineAction({
    description: "Creates a username + password account (Gmail-free save) linked to this device's guest identity, so all its existing score/friends/profile become the account's. The password is stored only as a salted PBKDF2 hash. Logging in with the same username+password on any phone/browser restores everything.",
    request: object({
      clientKey,
      username: string2().trim().min(3).max(20),
      password: string2().min(4).max(64)
    }),
    response: object({ ok: boolean2(), username: string2() }),
    async handler(ctx, args) {
      const me = identityKey(ctx, args.clientKey);
      if (!me.startsWith("guest:"))
        throw new Error("এখানে তোমার অ্যাকাউন্ট এমনিতেই সেভ থাকে — username account phone/browser-এ গেম খুলে বানাও");
      const { username, key } = checkedUsername(args.username);
      const db = ctx.db();
      const mine = (await db.select().from(userAccounts).where(eq(userAccounts.identityKey, me)).limit(1))[0];
      if (mine)
        throw new Error(`তোমার ইতিমধ্যে @${mine.username} account আছে — ওটা দিয়েই login করো`);
      const taken = (await db.select().from(userAccounts).where(eq(userAccounts.usernameKey, key)).limit(1))[0];
      if (taken)
        throw new Error("এই username অন্য কেউ নিয়েছে — আরেকটা বাছো");
      await db.insert(userAccounts).values({
        usernameKey: key,
        username,
        identityKey: me,
        passwordHash: await hashPassword(args.password)
      });
      return { ok: true, username };
    }
  }),
  loginUsernameAccount: defineAction({
    description: "Logs in with username + password and returns the account identity's client key for this device to adopt (score/friends/profile follow). This device's guest data is merged into the account, never dropped. Repeated wrong passwords lock the account for a few minutes.",
    request: object({
      clientKey,
      username: string2().trim().min(3).max(20),
      password: string2().min(4).max(64)
    }),
    response: object({
      ok: boolean2(),
      username: string2(),
      adoptClientKey: string2().nullable()
    }),
    async handler(ctx, args) {
      const me = identityKey(ctx, args.clientKey);
      if (!me.startsWith("guest:"))
        throw new Error("এখানে তুমি আগেই account দিয়ে ঢুকে আছো — username login phone/browser-এর জন্য");
      const { key } = checkedUsername(args.username);
      const db = ctx.db();
      const account = (await db.select().from(userAccounts).where(eq(userAccounts.usernameKey, key)).limit(1))[0];
      const wrong = new Error("Username বা password ভুল — আবার দেখে দাও");
      if (!account) {
        await hashPassword(args.password);
        throw wrong;
      }
      const now = Date.now();
      if (account.lockedUntil && account.lockedUntil.getTime() > now) {
        const minutes = Math.max(1, Math.ceil((account.lockedUntil.getTime() - now) / 60000));
        throw new Error(`অনেকবার ভুল password হয়েছে — ${minutes} মিনিট পরে আবার চেষ্টা করো`);
      }
      if (!await verifyPassword(args.password, account.passwordHash)) {
        const failed = account.failedAttempts + 1;
        await db.update(userAccounts).set({
          failedAttempts: failed >= 5 ? 0 : failed,
          lockedUntil: failed >= 5 ? new Date(now + 5 * 60000) : account.lockedUntil,
          updatedAt: new Date
        }).where(eq(userAccounts.usernameKey, key));
        throw wrong;
      }
      await db.update(userAccounts).set({ failedAttempts: 0, lockedUntil: null, updatedAt: new Date }).where(eq(userAccounts.usernameKey, key));
      if (account.identityKey === me)
        return { ok: true, username: account.username, adoptClientKey: null };
      await mergeIdentityInto(ctx, me, account.identityKey);
      const adoptClientKey = account.identityKey.startsWith("guest:") ? account.identityKey.slice("guest:".length) : null;
      return { ok: true, username: account.username, adoptClientKey };
    }
  }),
  setGoogleClientId: defineAction({
    description: "Owner only: saves (or clears, with an empty string) the Google OAuth web client ID that turns on Gmail sign-in for guest players in Android and desktop browsers. The owner creates the client ID in Google Cloud Console with this game's origin as an authorized JavaScript origin, then hands the ID to Muse to save here.",
    request: object({ clientId: string2().max(120) }),
    response: object({ configured: boolean2() }),
    async handler(ctx, args) {
      const v = ctx.viewer;
      const ownerOrOwnersAgent = v?.isOwner === true || v?.source === "local" && v.delegate === "agent" && !v.onBehalfOf;
      if (!ownerOrOwnersAgent)
        throw new Error("শুধু গেমের মালিকই এটা বদলাতে পারবে");
      const value = args.clientId.trim();
      if (value && !GOOGLE_CLIENT_ID_RE.test(value))
        throw new Error("Client ID-টা ঠিক ফরম্যাটে নেই (....apps.googleusercontent.com)");
      const db = ctx.db();
      if (!value) {
        await db.insert(serverConfig).values({ key: "google_client_id", value: "" }).onConflictDoUpdate({
          target: serverConfig.key,
          set: { value: "" }
        });
      } else {
        await db.insert(serverConfig).values({ key: "google_client_id", value }).onConflictDoUpdate({
          target: serverConfig.key,
          set: { value }
        });
      }
      ctx.invalidateQueries();
      return { configured: value.length > 0 };
    }
  }),
  setFcmServiceAccount: defineAction({
    description: "Owner only: saves the Firebase Admin SDK service-account JSON (secret) server-side so friend invites can push to the Android app via FCM even when the game is closed. The credential is stored only in server_config and never returned to any client.",
    request: object({ serviceAccountJson: string2().max(20000) }),
    response: object({ configured: boolean2(), projectId: string2() }),
    async handler(ctx, args) {
      const v = ctx.viewer;
      const ownerOrOwnersAgent = v?.isOwner === true || v?.source === "local" && v.delegate === "agent" && !v.onBehalfOf;
      if (!ownerOrOwnersAgent)
        throw new Error("শুধু গেমের মালিকই এটা বদলাতে পারবে");
      let parsed;
      try {
        parsed = JSON.parse(args.serviceAccountJson);
      } catch {
        throw new Error("JSON file-টা ঠিক নেই");
      }
      const projectId = parsed.project_id;
      const clientEmail = parsed.client_email;
      const privateKey = parsed.private_key;
      if (typeof projectId !== "string" || !/^[a-z0-9-]+$/.test(projectId) || typeof clientEmail !== "string" || !clientEmail.includes("@") || typeof privateKey !== "string" || !privateKey.includes("BEGIN PRIVATE KEY"))
        throw new Error("এটা Firebase Admin SDK service account JSON নয় (project_id/client_email/private_key নেই)");
      const db = ctx.db();
      const value = JSON.stringify({
        project_id: projectId,
        client_email: clientEmail,
        private_key: privateKey
      });
      await db.insert(serverConfig).values({ key: "fcm_service_account", value }).onConflictDoUpdate({
        target: serverConfig.key,
        set: { value }
      });
      fcmTokenCache = null;
      fcmTokenFailureUntil = 0;
      return { configured: true, projectId };
    }
  }),
  getFriends: defineAction({
    description: "Registers/refreshes the caller's player profile (presence heartbeat) and returns friends, incoming/outgoing friend requests, and pending game invites.",
    request: object({
      clientKey,
      name: nameInput,
      avatar: avatarInput,
      avatarKey: avatarKeyInput,
      netSlow: boolean2().optional(),
      savedFriends: array(object({
        publicId: string2().trim().min(4).max(20),
        name: string2().trim().min(1).max(24),
        avatar: string2().min(1).max(8)
      })).max(100).optional()
    }),
    response: object({
      myPublicId: string2(),
      myAvatarKey: string2().nullable(),
      myAvatarUrl: string2().nullable(),
      friends: array(friendPersonSchema),
      incomingRequests: array(friendPersonSchema),
      outgoingRequests: array(friendPersonSchema),
      invites: array(object({
        id: number2(),
        from: friendPersonSchema,
        playerCount: number2(),
        maxPlayers: number2(),
        phase: string2(),
        expiresAt: number2()
      }))
    }),
    async handler(ctx, args) {
      const me = identityKey(ctx, args.clientKey);
      const db = ctx.db();
      const myProfile = await upsertProfile(ctx, me, args.name, args.avatar, await validAvatarKey(ctx, args.avatarKey));
      if (typeof args.netSlow === "boolean") {
        await db.update(playerProfiles).set({ netSlow: args.netSlow ? 1 : 0, netAt: new Date }).where(eq(playerProfiles.identityKey, me));
      }
      await restoreSavedFriends(ctx, me, myProfile, args.savedFriends ?? []);
      const rows = await db.select().from(friendships).where(or(eq(friendships.requesterKey, me), eq(friendships.addresseeKey, me))).orderBy(desc(friendships.updatedAt));
      const otherKeys = [
        ...new Set(rows.map((r) => r.requesterKey === me ? r.addresseeKey : r.requesterKey))
      ];
      const profiles = otherKeys.length ? await db.select().from(playerProfiles).where(inArray(playerProfiles.identityKey, otherKeys)) : [];
      const profileByKey = new Map(profiles.map((p) => [p.identityKey, p]));
      const pick = (pred) => rows.filter(pred).map((r) => profileByKey.get(r.requesterKey === me ? r.addresseeKey : r.requesterKey)).filter((p) => !!p);
      const friends = await friendPeople(ctx, pick((r) => r.status === "accepted"));
      const rank = (p) => p.online && !p.inGame ? 0 : p.inGame ? 1 : 2;
      friends.sort((a, b) => rank(a) - rank(b) || b.lastSeenAt - a.lastSeenAt);
      const incomingRequests = await friendPeople(ctx, pick((r) => r.status === "pending" && r.addresseeKey === me));
      const outgoingRequests = await friendPeople(ctx, pick((r) => r.status === "pending" && r.requesterKey === me));
      const now = new Date;
      await db.delete(gameInvites).where(and(eq(gameInvites.status, "pending"), lt(gameInvites.expiresAt, now)));
      const inviteRows = await db.select().from(gameInvites).where(and(eq(gameInvites.toKey, me), eq(gameInvites.status, "pending"), gt(gameInvites.expiresAt, now))).orderBy(desc(gameInvites.createdAt)).limit(10);
      const invites = [];
      for (const inv of inviteRows) {
        let roomInfo;
        try {
          const { state } = await loadRoom(ctx, inv.roomCode);
          if (state.players.some((p) => p.key === me))
            continue;
          if (state.tournament)
            continue;
          if (state.removedKeys.includes(me))
            continue;
          if (state.phase !== "playing" && state.players.length >= state.settings.maxPlayers)
            continue;
          roomInfo = {
            playerCount: state.players.length,
            maxPlayers: state.settings.maxPlayers,
            phase: state.phase
          };
        } catch {
          continue;
        }
        const fromProfiles = await db.select().from(playerProfiles).where(eq(playerProfiles.identityKey, inv.fromKey)).limit(1);
        const fromProfile = fromProfiles[0];
        if (!fromProfile)
          continue;
        const [from] = await friendPeople(ctx, [fromProfile]);
        if (!from)
          continue;
        invites.push({
          id: inv.id,
          from,
          ...roomInfo,
          expiresAt: inv.expiresAt.getTime()
        });
      }
      const myAvatarUrls = await avatarUrls(ctx, [myProfile.avatarKey]);
      return {
        myPublicId: myProfile.publicId,
        myAvatarKey: myProfile.avatarKey ?? null,
        myAvatarUrl: myProfile.avatarKey ? myAvatarUrls.get(myProfile.avatarKey) ?? null : null,
        friends,
        incomingRequests,
        outgoingRequests,
        invites
      };
    }
  }),
  searchPlayers: defineAction({
    description: "Searches players by name to add as friends, with each result's relation to the caller.",
    request: object({ clientKey, query: string2().trim().min(1).max(24) }),
    response: object({
      results: array(friendPersonSchema.extend({
        relation: _enum(["friend", "pending_out", "pending_in", "none"])
      }))
    }),
    async handler(ctx, args) {
      const me = identityKey(ctx, args.clientKey);
      const db = ctx.db();
      const escaped = args.query.replace(/[%_\\]/g, "");
      if (!escaped)
        return { results: [] };
      const profiles = await db.select().from(playerProfiles).where(and(ne(playerProfiles.identityKey, me), not(like(playerProfiles.identityKey, `${SAVED_PLACEHOLDER_PREFIX}%`)), or(like(playerProfiles.name, `%${escaped}%`), eq(playerProfiles.publicId, escaped.toUpperCase())))).orderBy(desc(playerProfiles.lastSeenAt)).limit(10);
      const people = await friendPeople(ctx, profiles);
      const relations = await relationsFor(ctx, me, profiles.map((p) => p.identityKey));
      return {
        results: people.map((person, i) => ({
          ...person,
          relation: relations.get(profiles[i]?.identityKey ?? "") ?? "none"
        }))
      };
    }
  }),
  sendFriendRequest: defineAction({
    description: "Sends a friend request to a player by public id; if they already requested the caller, accepts theirs instead.",
    request: object({ clientKey, publicId: string2().min(4).max(20) }),
    response: object({
      status: _enum(["pending", "accepted"])
    }),
    async handler(ctx, args) {
      await requireAccount(ctx, args.clientKey);
      const me = identityKey(ctx, args.clientKey);
      const target = await profileByPublicId(ctx, args.publicId);
      if (target.identityKey === me)
        throw new Error("নিজেকেই বন্ধু করা যাবে না");
      const db = ctx.db();
      const existing = await db.select().from(friendships).where(or(and(eq(friendships.requesterKey, me), eq(friendships.addresseeKey, target.identityKey)), and(eq(friendships.requesterKey, target.identityKey), eq(friendships.addresseeKey, me)))).limit(1);
      const row = existing[0];
      if (row) {
        if (row.status === "accepted")
          return { status: "accepted" };
        if (row.addresseeKey === me) {
          await db.update(friendships).set({ status: "accepted", updatedAt: new Date }).where(eq(friendships.id, row.id));
          ctx.invalidateQueries();
          return { status: "accepted" };
        }
        return { status: "pending" };
      }
      await db.insert(friendships).values({
        requesterKey: me,
        addresseeKey: target.identityKey,
        status: "pending"
      });
      ctx.invalidateQueries();
      const myProfiles = await db.select().from(playerProfiles).where(eq(playerProfiles.identityKey, me)).limit(1);
      await sendPushToUser(ctx, target.identityKey, {
        title: "UNO Multiplayer",
        body: `${myProfiles[0]?.name ?? "একজন খেলোয়াড়"} তোমাকে বন্ধু যোগ করতে চায়`,
        inviteId: null
      });
      return { status: "pending" };
    }
  }),
  respondFriendRequest: defineAction({
    description: "Accepts or declines an incoming friend request.",
    request: object({
      clientKey,
      publicId: string2().min(4).max(20),
      accept: boolean2()
    }),
    response: object({ ok: boolean2() }),
    async handler(ctx, args) {
      await requireAccount(ctx, args.clientKey);
      const me = identityKey(ctx, args.clientKey);
      const target = await profileByPublicId(ctx, args.publicId);
      const db = ctx.db();
      const rows = await db.select().from(friendships).where(and(eq(friendships.requesterKey, target.identityKey), eq(friendships.addresseeKey, me), eq(friendships.status, "pending"))).limit(1);
      const row = rows[0];
      if (!row)
        throw new Error("এই অনুরোধটা আর নেই");
      if (args.accept) {
        await db.update(friendships).set({ status: "accepted", updatedAt: new Date }).where(eq(friendships.id, row.id));
      } else {
        await db.delete(friendships).where(eq(friendships.id, row.id));
      }
      ctx.invalidateQueries();
      return { ok: true };
    }
  }),
  removeFriend: defineAction({
    description: "Removes a friend, or cancels a pending friend request in either direction.",
    request: object({ clientKey, publicId: string2().min(4).max(20) }),
    response: object({ ok: boolean2() }),
    async handler(ctx, args) {
      await requireAccount(ctx, args.clientKey);
      const me = identityKey(ctx, args.clientKey);
      const target = await profileByPublicId(ctx, args.publicId);
      const db = ctx.db();
      await db.delete(friendships).where(or(and(eq(friendships.requesterKey, me), eq(friendships.addresseeKey, target.identityKey)), and(eq(friendships.requesterKey, target.identityKey), eq(friendships.addresseeKey, me))));
      ctx.invalidateQueries();
      return { ok: true };
    }
  }),
  inviteFriend: defineAction({
    description: "Invites an accepted friend into a room the caller is in. The friend gets a join prompt and enters without typing any room code.",
    request: object({
      clientKey,
      publicId: string2().min(4).max(20),
      code: codeInput
    }),
    response: object({ ok: boolean2() }),
    async handler(ctx, args) {
      await requireAccount(ctx, args.clientKey);
      const me = identityKey(ctx, args.clientKey);
      const target = await profileByPublicId(ctx, args.publicId);
      const relations = await relationsFor(ctx, me, [target.identityKey]);
      if (relations.get(target.identityKey) !== "friend")
        throw new Error("শুধু বন্ধুকেই খেলায় ডাকা যাবে — আগে বন্ধু যোগ করো");
      const { row, state } = await loadRoom(ctx, args.code);
      if (!state.players.some((p) => p.key === me && !p.left))
        throw new Error("তুমি এই রুমে নেই — আগে রুমে ঢোকো");
      if (state.tournament)
        throw new Error("টুর্নামেন্ট ম্যাচে বন্ধু ডাকা যাবে না");
      if (state.removedKeys.includes(target.identityKey))
        throw new Error(`${target.name}-কে এই রুম থেকে সরিয়ে দেওয়া হয়েছে`);
      if (state.players.some((p) => p.key === target.identityKey))
        throw new Error(`${target.name} ইতিমধ্যে এই রুমেই আছে`);
      if (state.phase !== "playing" && state.players.length >= state.settings.maxPlayers)
        throw new Error("রুম ভরে গেছে — সিট খালি হলে আবার ডাকো");
      const db = ctx.db();
      const expiresAt = new Date(Date.now() + 10 * 60 * 1000);
      const existing = await db.select().from(gameInvites).where(and(eq(gameInvites.fromKey, me), eq(gameInvites.toKey, target.identityKey), eq(gameInvites.roomCode, row.code), eq(gameInvites.status, "pending"))).limit(1);
      let inviteId = null;
      if (existing[0]) {
        inviteId = existing[0].id;
        await db.update(gameInvites).set({ expiresAt }).where(eq(gameInvites.id, existing[0].id));
      } else {
        const inserted = await db.insert(gameInvites).values({
          fromKey: me,
          toKey: target.identityKey,
          roomCode: row.code,
          status: "pending",
          expiresAt
        }).returning();
        inviteId = inserted[0]?.id ?? null;
      }
      ctx.invalidateQueries();
      const myProfiles = await db.select().from(playerProfiles).where(eq(playerProfiles.identityKey, me)).limit(1);
      const myName = myProfiles[0]?.name ?? "বন্ধু";
      await sendPushToUser(ctx, target.identityKey, {
        title: "UNO Multiplayer",
        body: `${myName} তোমাকে খেলায় ডাকছে — চাপ দিলেই রুমে ঢুকে যাবে`,
        inviteId
      });
      return { ok: true };
    }
  }),
  respondInvite: defineAction({
    description: "Accepts a friend's game invite (joining their room directly, no code needed) or declines it.",
    request: object({
      clientKey,
      inviteId: number2().int().positive(),
      accept: boolean2(),
      name: nameInput,
      avatar: avatarInput,
      avatarKey: avatarKeyInput
    }),
    response: object({
      code: string2().nullable(),
      room: roomViewSchema.nullable()
    }),
    async handler(ctx, args) {
      await requireAccount(ctx, args.clientKey);
      const me = identityKey(ctx, args.clientKey);
      const db = ctx.db();
      const rows = await db.select().from(gameInvites).where(and(eq(gameInvites.id, args.inviteId), eq(gameInvites.toKey, me), eq(gameInvites.status, "pending"))).limit(1);
      const inv = rows[0];
      if (!inv)
        throw new Error("এই আমন্ত্রণটা আর নেই");
      if (inv.expiresAt.getTime() < Date.now()) {
        await db.delete(gameInvites).where(eq(gameInvites.id, inv.id));
        throw new Error("আমন্ত্রণের সময় শেষ — বন্ধুকে আবার ডাকতে বলো");
      }
      if (!args.accept) {
        await db.update(gameInvites).set({ status: "declined" }).where(eq(gameInvites.id, inv.id));
        ctx.invalidateQueries();
        return { code: null, room: null };
      }
      {
        const { state } = await loadRoom(ctx, inv.roomCode);
        if (state.phase !== "playing" && state.players.length >= state.settings.maxPlayers && !state.players.some((p) => p.key === me))
          throw new Error("রুম ভরে গেছে — সিট খালি হলে আবার চেষ্টা করো");
      }
      const joined = await joinRoomInternal(ctx, me, inv.roomCode, args.name, args.avatar, args.avatarKey, false);
      await db.update(gameInvites).set({ status: "accepted" }).where(eq(gameInvites.id, inv.id));
      ctx.invalidateQueries();
      return joined;
    }
  }),
  getPrivateChats: defineAction({
    description: "Lists private-chat threads with accepted friends: last message and unread count per friend, so the friends list can show chat badges.",
    request: object({ clientKey }),
    response: object({
      threads: array(object({
        publicId: string2(),
        lastText: string2().nullable(),
        lastAt: number2().nullable(),
        unread: number2()
      })),
      totalUnread: number2()
    }),
    async handler(ctx, args) {
      const me = identityKey(ctx, args.clientKey);
      const db = ctx.db();
      const rows = await db.select().from(privateMessages).where(or(eq(privateMessages.fromKey, me), eq(privateMessages.toKey, me))).orderBy(desc(privateMessages.id)).limit(500);
      const unreadRows = await db.select().from(privateMessages).where(and(eq(privateMessages.toKey, me), sql`${privateMessages.readAt} IS NULL`)).orderBy(desc(privateMessages.id)).limit(2000);
      const otherKeys = [
        ...new Set([
          ...rows.map((r) => r.fromKey === me ? r.toKey : r.fromKey),
          ...unreadRows.map((r) => r.fromKey)
        ])
      ];
      const profiles = otherKeys.length ? await db.select().from(playerProfiles).where(inArray(playerProfiles.identityKey, otherKeys)) : [];
      const publicIdByKey = new Map(profiles.map((pr) => [pr.identityKey, pr.publicId]));
      const byOther = new Map;
      for (const r of rows) {
        const other = r.fromKey === me ? r.toKey : r.fromKey;
        const publicId = publicIdByKey.get(other);
        if (!publicId)
          continue;
        let thread = byOther.get(other);
        if (!thread) {
          thread = {
            publicId,
            lastText: r.text,
            lastAt: r.createdAt.getTime(),
            unread: 0
          };
          byOther.set(other, thread);
        }
      }
      for (const r of unreadRows) {
        const publicId = publicIdByKey.get(r.fromKey);
        if (!publicId)
          continue;
        let thread = byOther.get(r.fromKey);
        if (!thread) {
          thread = {
            publicId,
            lastText: r.text,
            lastAt: r.createdAt.getTime(),
            unread: 0
          };
          byOther.set(r.fromKey, thread);
        }
        thread.unread += 1;
      }
      const threads = [...byOther.values()].sort((a, b) => b.lastAt - a.lastAt);
      return {
        threads,
        totalUnread: threads.reduce((sum, t) => sum + t.unread, 0)
      };
    }
  }),
  getPrivateChat: defineAction({
    description: "Returns the private message history with one accepted friend (latest 80) and marks their messages as read.",
    request: object({
      clientKey,
      publicId: string2().min(4).max(20)
    }),
    response: object({
      friend: friendPersonSchema,
      messages: array(object({
        id: number2(),
        text: string2(),
        mine: boolean2(),
        at: number2()
      }))
    }),
    async handler(ctx, args) {
      const me = identityKey(ctx, args.clientKey);
      const target = await profileByPublicId(ctx, args.publicId);
      const relations = await relationsFor(ctx, me, [target.identityKey]);
      if (relations.get(target.identityKey) !== "friend")
        throw new Error("শুধু বন্ধুর সাথেই private chat করা যাবে — আগে বন্ধু যোগ করো");
      const db = ctx.db();
      await db.update(privateMessages).set({ readAt: new Date }).where(and(eq(privateMessages.fromKey, target.identityKey), eq(privateMessages.toKey, me)));
      const rows = await db.select().from(privateMessages).where(or(and(eq(privateMessages.fromKey, me), eq(privateMessages.toKey, target.identityKey)), and(eq(privateMessages.fromKey, target.identityKey), eq(privateMessages.toKey, me)))).orderBy(desc(privateMessages.id)).limit(80);
      const [friend] = await friendPeople(ctx, [target]);
      if (!friend)
        throw new Error("এই খেলোয়াড়কে পাওয়া গেল না");
      ctx.invalidateQueries();
      return {
        friend,
        messages: rows.reverse().map((r) => ({
          id: r.id,
          text: r.text,
          mine: r.fromKey === me,
          at: r.createdAt.getTime()
        }))
      };
    }
  }),
  sendPrivateChat: defineAction({
    description: "Sends a private message to an accepted friend. If the friend is offline, a phone notification carries the message.",
    request: object({
      clientKey,
      publicId: string2().min(4).max(20),
      text: string2().trim().min(1).max(500)
    }),
    response: object({
      message: object({
        id: number2(),
        text: string2(),
        mine: boolean2(),
        at: number2()
      })
    }),
    async handler(ctx, args) {
      await requireAccount(ctx, args.clientKey);
      const me = identityKey(ctx, args.clientKey);
      const target = await profileByPublicId(ctx, args.publicId);
      const relations = await relationsFor(ctx, me, [target.identityKey]);
      if (relations.get(target.identityKey) !== "friend")
        throw new Error("শুধু বন্ধুকেই private message পাঠানো যাবে — আগে বন্ধু যোগ করো");
      const db = ctx.db();
      const last = await db.select({ createdAt: privateMessages.createdAt }).from(privateMessages).where(eq(privateMessages.fromKey, me)).orderBy(desc(privateMessages.id)).limit(1);
      if (last[0] && Date.now() - last[0].createdAt.getTime() < 300)
        throw new Error("একটু ধীরে — পরেরটা এক সেকেন্ড পরে পাঠাও");
      const inserted = await db.insert(privateMessages).values({ fromKey: me, toKey: target.identityKey, text: args.text }).returning();
      const row = inserted[0];
      if (!row)
        throw new Error("মেসেজ পাঠানো গেল না, আবার চেষ্টা করো");
      ctx.invalidateQueries();
      if (Date.now() - target.lastSeenAt.getTime() > 60000) {
        const myProfiles = await db.select().from(playerProfiles).where(eq(playerProfiles.identityKey, me)).limit(1);
        const myName = myProfiles[0]?.name ?? "বন্ধু";
        await sendPushToUser(ctx, target.identityKey, {
          title: `\uD83D\uDCAC ${myName}`,
          body: args.text.slice(0, 120),
          inviteId: null
        });
      }
      return {
        message: {
          id: row.id,
          text: row.text,
          mine: true,
          at: row.createdAt.getTime()
        }
      };
    }
  }),
  getStore: defineAction({
    description: "Returns the XP store: spendable XP balance (auto-granted for games/wins since last visit, easier earning), owned/equipped items, tickets, daily claim state.",
    request: object({ clientKey }),
    response: object({
      balance: number2(),
      owned: array(string2()),
      equipped: record(string2(), string2()),
      tickets: number2(),
      dailyClaimed: boolean2(),
      dailyStreak: number2(),
      dailyNextStreak: number2(),
      doubleActive: boolean2(),
      granted: number2(),
      coins: number2(),
      seasonXp: number2(),
      claimedTiers: array(string2())
    }),
    async handler(ctx, args) {
      const me = identityKey(ctx, args.clientKey);
      const w = await loadWallet(ctx, me);
      return walletView(w);
    }
  }),
  getStoreV2: defineAction({
    description: "Returns the saved Store V2 state for this player plus the game wallet (coins, XP, tickets, owned, equipped) to seed/merge it.",
    request: object({ clientKey }),
    response: object({
      state: string2().nullable(),
      coins: number2(),
      balance: number2(),
      tickets: number2(),
      seasonXp: number2(),
      owned: array(string2()),
      equipped: record(string2(), string2()),
      dailyClaimed: boolean2(),
      dailyStreak: number2(),
      dailyNextStreak: number2()
    }),
    async handler(ctx, args) {
      const me = identityKey(ctx, args.clientKey);
      const w = await loadWallet(ctx, me);
      const db = ctx.db();
      const row = (await db.select().from(serverConfig).where(eq(serverConfig.key, `store-v2:${me}`)).limit(1))[0];
      const unlimited = w.redeemed.includes("v2:freeallcode");
      const MAX = 999999999;
      return {
        state: row?.value ?? null,
        coins: unlimited ? MAX : w.coins,
        balance: unlimited ? MAX : w.balance,
        tickets: unlimited ? MAX : w.tickets,
        seasonXp: unlimited ? MAX : w.seasonXp,
        owned: w.owned,
        equipped: w.equipped,
        dailyClaimed: dailyRewardState(w).claimedToday,
        dailyStreak: w.dailyStreak,
        dailyNextStreak: dailyRewardState(w).nextStreak
      };
    }
  }),
  saveStoreV2: defineAction({
    description: "Saves the Store V2 state for this player and syncs coins/XP/tickets/season XP plus mapped owned/equipped items into the game wallet.",
    request: object({
      clientKey,
      state: string2().max(400000),
      coins: number2().int().min(0).max(999999999),
      xp: number2().int().min(0).max(999999999),
      tickets: number2().int().min(0).max(999999999),
      seasonXp: number2().int().min(0).max(999999999),
      owned: array(string2().max(60)).max(500),
      equipped: record(string2().max(40), string2().max(60))
    }),
    response: object({ ok: boolean2() }),
    async handler(ctx, args) {
      const me = identityKey(ctx, args.clientKey);
      const db = ctx.db();
      const key = `store-v2:${me}`;
      const w = await loadWallet(ctx, me);
      const prevRow = (await db.select().from(serverConfig).where(eq(serverConfig.key, key)).limit(1))[0];
      let prev = null;
      try {
        prev = prevRow ? JSON.parse(prevRow.value) : null;
      } catch {
        prev = null;
      }
      const first = !prev;
      const unlimited = w.redeemed.includes("v2:freeallcode");
      const MAX = 999999999;
      const capCoins = unlimited ? MAX : first ? w.coins + 33000 : (prev?.coins ?? w.coins) + 11000;
      const capXp = unlimited ? MAX : first ? w.balance + 12000 : (prev?.xp ?? w.balance) + 11000;
      const capTickets = unlimited ? MAX : first ? w.tickets + 35 : (prev?.tickets ?? w.tickets) + 15;
      const coins = Math.min(args.coins, capCoins);
      const xp = Math.min(args.xp, capXp);
      const tickets = Math.min(args.tickets, capTickets);
      let state = args.state;
      try {
        const parsed = JSON.parse(state);
        parsed.coins = coins;
        parsed.xp = xp;
        parsed.tickets = tickets;
        const prevGems = typeof prev?.gems === "number" ? prev.gems : 500;
        parsed.gems = Math.min(typeof parsed.gems === "number" ? parsed.gems : 0, unlimited ? MAX : first ? 1500 : prevGems + 1000);
        if (unlimited)
          parsed.seasonXp = MAX;
        state = JSON.stringify(parsed);
      } catch {}
      await db.insert(serverConfig).values({ key, value: state }).onConflictDoUpdate({ target: serverConfig.key, set: { value: state } });
      w.coins = coins;
      w.balance = xp;
      w.tickets = tickets;
      w.seasonXp = unlimited ? MAX : Math.max(w.seasonXp, Math.min(args.seasonXp, w.seasonXp + 5000));
      const valid = new Set(STORE_ITEMS.map((i) => i.id));
      const already = new Set(w.owned);
      const equippedIds = Object.values(args.equipped).filter((id) => id && valid.has(id) && args.owned.includes(id) && !already.has(id));
      const rest = [...new Set(args.owned.filter((id) => valid.has(id) && !already.has(id) && !equippedIds.includes(id)))].slice(0, 4);
      const additions = [...new Set([...equippedIds, ...rest])];
      w.owned = [...w.owned, ...additions];
      const ownedNow = new Set(w.owned);
      for (const [slot, itemId] of Object.entries(args.equipped)) {
        if (itemId && valid.has(itemId) && ownedNow.has(itemId))
          w.equipped[slot] = itemId;
      }
      await saveWallet(ctx, w);
      return { ok: true };
    }
  }),
  redeemStoreV2Code: defineAction({
    description: "Validates a Store V2 gift/redeem code server-side (codes never ship in the client) and marks it redeemed once per player.",
    request: object({ clientKey, code: string2().min(1).max(40) }),
    response: object({
      ok: boolean2(),
      already: boolean2(),
      coins: number2(),
      xp: number2(),
      tickets: number2(),
      unlimited: boolean2()
    }),
    async handler(ctx, args) {
      const me = identityKey(ctx, args.clientKey);
      const code = args.code.trim().toLowerCase();
      const REDEEM_CODES = {
        token10k: { coins: 1e4, xp: 0, tickets: 0 },
        xp10k: { coins: 0, xp: 1e4, tickets: 0 },
        ticket10: { coins: 0, xp: 0, tickets: 10 },
        gold5000: { coins: 5000, xp: 0, tickets: 0 },
        coin5000: { coins: 5000, xp: 0, tickets: 0 },
        token5000: { coins: 5000, xp: 0, tickets: 0 },
        rich5000: { coins: 5000, xp: 0, tickets: 0 },
        bonus5000: { coins: 5000, xp: 0, tickets: 0 },
        xp5000: { coins: 0, xp: 5000, tickets: 0 },
        level5000: { coins: 0, xp: 5000, tickets: 0 },
        star5000: { coins: 0, xp: 5000, tickets: 0 },
        proxp5000: { coins: 0, xp: 5000, tickets: 0 },
        mega5000: { coins: 0, xp: 5000, tickets: 0 },
        tour5: { coins: 1000, xp: 0, tickets: 5 },
        cup5: { coins: 1000, xp: 0, tickets: 5 },
        arena5: { coins: 1000, xp: 0, tickets: 5 },
        champ5: { coins: 1000, xp: 0, tickets: 5 },
        league5: { coins: 1000, xp: 0, tickets: 5 },
        fire2000: { coins: 2000, xp: 500, tickets: 0 },
        ice2000: { coins: 2000, xp: 500, tickets: 0 },
        neon2000: { coins: 2000, xp: 500, tickets: 0 },
        galaxy2000: { coins: 2000, xp: 500, tickets: 0 },
        dragon2000: { coins: 2000, xp: 500, tickets: 0 },
        royal2000: { coins: 2000, xp: 500, tickets: 0 },
        cyber2000: { coins: 2000, xp: 500, tickets: 0 },
        anime2000: { coins: 2000, xp: 500, tickets: 0 },
        matrix2000: { coins: 2000, xp: 500, tickets: 0 },
        sakura2000: { coins: 2000, xp: 500, tickets: 0 },
        win1000: { coins: 500, xp: 1000, tickets: 0 },
        king1000: { coins: 500, xp: 1000, tickets: 0 },
        ace1000: { coins: 500, xp: 1000, tickets: 0 },
        hero1000: { coins: 500, xp: 1000, tickets: 0 },
        boss1000: { coins: 500, xp: 1000, tickets: 0 },
        luck1000: { coins: 500, xp: 1000, tickets: 0 },
        fast1000: { coins: 500, xp: 1000, tickets: 0 },
        cool1000: { coins: 500, xp: 1000, tickets: 0 },
        top1000: { coins: 500, xp: 1000, tickets: 0 },
        vip1000: { coins: 500, xp: 1000, tickets: 0 },
        play501: { coins: 500, xp: 200, tickets: 1 },
        fun502: { coins: 500, xp: 200, tickets: 1 },
        joy503: { coins: 500, xp: 200, tickets: 1 },
        card504: { coins: 500, xp: 200, tickets: 1 },
        deck505: { coins: 500, xp: 200, tickets: 1 },
        hand506: { coins: 500, xp: 200, tickets: 1 },
        turn507: { coins: 500, xp: 200, tickets: 1 },
        skip508: { coins: 500, xp: 200, tickets: 1 },
        draw509: { coins: 500, xp: 200, tickets: 1 },
        wild510: { coins: 500, xp: 200, tickets: 1 },
        plus511: { coins: 500, xp: 200, tickets: 1 },
        zero512: { coins: 500, xp: 200, tickets: 1 }
      };
      const legacy = code === "mygift" || code === "141162";
      const freeAll = code === "freeallcode";
      const MAX = 999999999;
      const reward = freeAll ? { coins: MAX, xp: MAX, tickets: MAX } : legacy ? { coins: 1000, xp: 1e4, tickets: 10 } : REDEEM_CODES[code];
      if (!reward)
        return { ok: false, already: false, coins: 0, xp: 0, tickets: 0, unlimited: false };
      const flag = legacy ? "v2-gift" : `v2:${code}`;
      const w = await loadWallet(ctx, me);
      if (w.redeemed.includes(flag))
        return { ok: false, already: true, coins: 0, xp: 0, tickets: 0, unlimited: freeAll };
      w.redeemed = [...w.redeemed, flag];
      if (freeAll) {
        w.coins = MAX;
        w.balance = MAX;
        w.tickets = MAX;
        w.seasonXp = MAX;
      }
      await saveWallet(ctx, w);
      return { ok: true, already: false, ...reward, unlimited: freeAll };
    }
  }),
  claimDailyXp: defineAction({
    description: "Claims today's daily login reward from the Store page 7-day streak calendar (XP + coins, tickets on Day 5/7; season pass doubles XP+coins, double XP doubles XP).",
    request: object({ clientKey }),
    response: object({
      balance: number2(),
      claimed: number2(),
      claimedCoins: number2(),
      claimedTickets: number2(),
      coins: number2(),
      tickets: number2(),
      streak: number2()
    }),
    async handler(ctx, args) {
      const me = identityKey(ctx, args.clientKey);
      const w = await loadWallet(ctx, me);
      const state = dailyRewardState(w);
      if (state.claimedToday)
        throw new Error("আজকের daily reward নেওয়া হয়ে গেছে, কাল আবার পাবে");
      let xp = state.reward.xp;
      let coins = state.reward.coins;
      const tickets = state.reward.tickets;
      if (w.owned.includes("season-pass")) {
        xp *= 2;
        coins *= 2;
      }
      if (w.doubleUntil && w.doubleUntil.getTime() > Date.now())
        xp *= 2;
      w.balance += xp;
      w.coins += coins;
      w.tickets += tickets;
      w.seasonXp += 20;
      w.dailyStreak = state.nextStreak;
      w.dailyClaimDay = state.today;
      await saveWallet(ctx, w);
      return {
        balance: w.balance,
        claimed: xp,
        claimedCoins: coins,
        claimedTickets: tickets,
        coins: w.coins,
        tickets: w.tickets,
        streak: w.dailyStreak
      };
    }
  }),
  buyStoreItem: defineAction({
    description: "Buys a store item with XP. Lucky draw and mystery box grant a random reward; double XP activates 24h; tournament ticket adds a ticket.",
    request: object({ clientKey, itemId: string2().min(1).max(40), qty: number2().int().min(1).max(10).optional() }),
    response: object({
      balance: number2(),
      owned: array(string2()),
      tickets: number2(),
      reward: string2().nullable()
    }),
    async handler(ctx, args) {
      const me = identityKey(ctx, args.clientKey);
      const found = STORE_ITEMS.find((i) => i.id === args.itemId);
      if (!found)
        throw new Error("এই item store-এ নেই");
      const item = { ...found };
      const w = await loadWallet(ctx, me);
      if (item.kind === "own" && w.owned.includes(item.id))
        throw new Error("এটা আগেই কেনা আছে");
      const packPrices = {
        "tournament-ticket": { 1: 200, 3: 500, 5: 750, 10: 1300 },
        "double-xp": { 1: 250, 2: 450, 3: 1000, 4: 2500 }
      };
      const packQty = args.qty ?? 1;
      const packPrice = packPrices[item.id]?.[packQty];
      if (packPrice !== undefined)
        item.price = packPrice;
      const coinPrefixes = ["card-skin", "frame", "board", "win-fx", "name-color", "gif-pack", "title", "profile-bg", "pet", "anim-avatar", "room-deco", "plus4-fx", "vip", "custom-card"];
      const payCoins = item.id === "tournament-ticket" || item.id === "double-xp" || item.id === "mystery-box" || item.id === "season-pass" || coinPrefixes.some((p) => item.id.startsWith(p + "-"));
      if (payCoins) {
        if (w.coins < item.price)
          throw new Error(`কয়েন কম আছে — লাগবে ${item.price}, তোমার আছে ${w.coins}`);
        w.coins -= item.price;
      } else {
        if (w.balance < item.price)
          throw new Error(`XP কম আছে — লাগবে ${item.price}, তোমার আছে ${w.balance}`);
        w.balance -= item.price;
      }
      let reward = null;
      if (item.id === "double-xp") {
        const mins = [30, 60, 180, 1440][packQty - 1] ?? 30;
        w.doubleUntil = new Date(Date.now() + mins * 60 * 1000);
        reward = `Double XP চালু (${mins} মিনিট)`;
      } else if (item.id === "tournament-ticket") {
        w.tickets += packQty;
        reward = `Tournament ticket +${packQty} (মোট ${w.tickets})`;
      } else if (item.id === "lucky-draw") {
        const prizes = ["50 XP", "500 কয়েন", "100 XP", "1 টিকিট", "250 XP", "1000 কয়েন", "700 XP", "150 XP"];
        const idx = Math.floor(Math.random() * prizes.length);
        const label = prizes[idx] ?? "50 XP";
        if (label.endsWith("XP"))
          w.balance += parseInt(label, 10);
        else if (label.endsWith("কয়েন"))
          w.coins += parseInt(label, 10);
        else
          w.tickets += 1;
        reward = `Lucky draw-এ ${label} পেলে!`;
      } else if (item.id === "mystery-box") {
        const pool = STORE_ITEMS.filter((i) => i.kind === "own" && !w.owned.includes(i.id));
        if (pool.length) {
          const got = pool[Math.floor(Math.random() * pool.length)];
          if (got) {
            w.owned.push(got.id);
            reward = `Mystery box-এ পেলে: ${got.name}`;
          }
        } else {
          w.balance += 500;
          reward = "সব item কেনা আছে, তাই 500 XP ফেরত পেলে";
        }
      } else {
        w.owned.push(item.id);
        reward = `${item.name} কেনা হয়েছে`;
      }
      await saveWallet(ctx, w);
      return { balance: w.balance, owned: w.owned, tickets: w.tickets, reward };
    }
  }),
  equipStoreItem: defineAction({
    description: "Equips or unequips an owned store item in its slot.",
    request: object({ clientKey, itemId: string2().min(1).max(40), setOnly: boolean2().optional() }),
    response: object({ equipped: record(string2(), string2()) }),
    async handler(ctx, args) {
      const me = identityKey(ctx, args.clientKey);
      const item = STORE_ITEMS.find((i) => i.id === args.itemId);
      if (!item)
        throw new Error("এই item store-এ নেই");
      const w = await loadWallet(ctx, me);
      if (!w.owned.includes(item.id))
        throw new Error("আগে item-টা কিনতে হবে");
      if (!args.setOnly && w.equipped[item.slot] === item.id)
        delete w.equipped[item.slot];
      else
        w.equipped[item.slot] = item.id;
      await saveWallet(ctx, w);
      return { equipped: w.equipped };
    }
  }),
  shareXp: defineAction({
    description: "Shares XP with a friend by their player ID (publicId). Deducts from the sender and credits the friend, recorded in xp_transfers.",
    request: object({
      clientKey,
      toPublicId: string2().min(3).max(30),
      amount: number2().int().min(10).max(1e5)
    }),
    response: object({ balance: number2(), toName: string2() }),
    async handler(ctx, args) {
      const me = identityKey(ctx, args.clientKey);
      const db = ctx.db();
      const target = (await db.select().from(playerProfiles).where(eq(playerProfiles.publicId, args.toPublicId.trim().toUpperCase())).limit(1))[0];
      if (!target)
        throw new Error("এই ID-র player পাওয়া যায়নি");
      if (target.identityKey === me)
        throw new Error("নিজেকে XP share করা যাবে না");
      const w = await loadWallet(ctx, me);
      if (w.balance < args.amount)
        throw new Error(`XP কম আছে — তোমার আছে ${w.balance}`);
      w.balance -= args.amount;
      await saveWallet(ctx, w);
      const tw = await loadWallet(ctx, target.identityKey);
      tw.balance += args.amount;
      await saveWallet(ctx, tw);
      await db.insert(xpTransfers).values({
        fromKey: me,
        toKey: target.identityKey,
        amount: args.amount
      });
      return { balance: w.balance, toName: target.name };
    }
  }),
  claimSeasonTier: defineAction({
    description: "Claims a season-pass tier reward (free coins or premium XP) once season XP reaches the tier.",
    request: object({ clientKey, tier: number2().int().min(1).max(10), premium: boolean2() }),
    response: object({ balance: number2(), coins: number2(), claimed: string2() }),
    handler: async (ctx, args) => {
      const w = await loadWallet(ctx, identityKey(ctx, args.clientKey));
      if (w.seasonXp < args.tier * 100)
        throw new Error(`এই ধাপে ${args.tier * 100} season XP লাগবে, তোমার আছে ${w.seasonXp}`);
      if (args.premium && !w.owned.includes("season-pass"))
        throw new Error("Premium ধাপে Season pass লাগবে");
      const id = `tier:${args.premium ? "p" : "f"}${args.tier}`;
      if (w.redeemed.includes(id))
        throw new Error("এই ধাপের পুরস্কার আগেই নিয়েছ");
      w.redeemed.push(id);
      if (args.premium)
        w.balance += args.tier * 50;
      else
        w.coins += args.tier * 100;
      await saveWallet(ctx, w);
      ctx.invalidateQueries();
      return { balance: w.balance, coins: w.coins, claimed: id };
    }
  }),
  redeemCode: defineAction({
    description: "Redeems a promo code for free XP. Each account can redeem a code only once.",
    request: object({ clientKey, code: string2().min(3).max(30) }),
    response: object({ balance: number2(), claimed: number2() }),
    async handler(ctx, args) {
      const me = identityKey(ctx, args.clientKey);
      const code = args.code.trim();
      const REDEEM_CODES = { "141162": 1e4 };
      const amount = REDEEM_CODES[code];
      if (!amount)
        throw new Error("এই code ঠিক নেই");
      const w = await loadWallet(ctx, me);
      if (w.redeemed.includes(code))
        throw new Error("এই code আগেই redeem করা হয়েছে — একবারই পাওয়া যায়");
      w.redeemed.push(code);
      w.balance += amount;
      await saveWallet(ctx, w);
      return { balance: w.balance, claimed: amount };
    }
  })
};

// src/server-entry.ts
var ROOT = dirname(fileURLToPath(import.meta.url));
var PUBLIC_DIR = join(ROOT, "public");
var DATA_DIR = process.env.DATA_DIR ?? join(ROOT, "data");
var BLOB_DIR = join(DATA_DIR, "blobs");
mkdirSync(BLOB_DIR, { recursive: true });
var sqlite = new DatabaseSync(join(DATA_DIR, "uno.db"));
sqlite.exec(`
  CREATE TABLE IF NOT EXISTS rooms (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    code TEXT NOT NULL UNIQUE,
    host_key TEXT NOT NULL,
    phase TEXT NOT NULL,
    is_public INTEGER NOT NULL DEFAULT 0,
    state TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS messages (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    room_id INTEGER NOT NULL,
    sender_key TEXT NOT NULL,
    name TEXT NOT NULL,
    avatar TEXT NOT NULL,
    avatar_key TEXT,
    text TEXT NOT NULL,
    kind TEXT NOT NULL,
    created_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS player_stats (
    identity_key TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    avatar TEXT NOT NULL,
    avatar_key TEXT,
    wins INTEGER NOT NULL DEFAULT 0,
    games INTEGER NOT NULL DEFAULT 0,
    abandoned INTEGER NOT NULL DEFAULT 0,
    points INTEGER NOT NULL DEFAULT 0,
    updated_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS tournaments (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    code TEXT NOT NULL UNIQUE,
    host_key TEXT NOT NULL,
    phase TEXT NOT NULL,
    state TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS voice_signals (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    room_code TEXT NOT NULL,
    from_seat INTEGER NOT NULL,
    to_seat INTEGER NOT NULL,
    kind TEXT NOT NULL,
    payload TEXT NOT NULL,
    created_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS player_profiles (
    identity_key TEXT PRIMARY KEY,
    public_id TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    avatar TEXT NOT NULL,
    avatar_key TEXT,
    last_seen_at INTEGER NOT NULL,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS friendships (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    requester_key TEXT NOT NULL,
    addressee_key TEXT NOT NULL,
    status TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  );
  CREATE UNIQUE INDEX IF NOT EXISTS friendships_pair_idx
    ON friendships (requester_key, addressee_key);
  CREATE TABLE IF NOT EXISTS game_invites (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    from_key TEXT NOT NULL,
    to_key TEXT NOT NULL,
    room_code TEXT NOT NULL,
    status TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    expires_at INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS game_invites_to_idx
    ON game_invites (to_key, status);
  CREATE TABLE IF NOT EXISTS push_subscriptions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    identity_key TEXT NOT NULL,
    endpoint TEXT NOT NULL UNIQUE,
    p256dh TEXT NOT NULL,
    auth TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS push_subscriptions_identity_idx
    ON push_subscriptions (identity_key);
  CREATE TABLE IF NOT EXISTS fcm_tokens (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    identity_key TEXT NOT NULL,
    token TEXT NOT NULL UNIQUE,
    platform TEXT NOT NULL DEFAULT 'android',
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS fcm_tokens_identity_idx
    ON fcm_tokens (identity_key);
  CREATE TABLE IF NOT EXISTS server_config (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );
  -- These two were missing here while the engine already used them:
  -- private chat and the daily leaderboard errored on the live server,
  -- and finishing a round could throw after the result was saved.
  CREATE TABLE IF NOT EXISTS private_messages (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    from_key TEXT NOT NULL,
    to_key TEXT NOT NULL,
    text TEXT NOT NULL,
    read_at INTEGER,
    created_at INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS private_messages_pair_idx
    ON private_messages (from_key, to_key, id);
  CREATE INDEX IF NOT EXISTS private_messages_to_idx
    ON private_messages (to_key, read_at, id);
  CREATE TABLE IF NOT EXISTS daily_stats (
    identity_key TEXT NOT NULL,
    day TEXT NOT NULL,
    name TEXT NOT NULL,
    avatar TEXT NOT NULL,
    avatar_key TEXT,
    wins INTEGER NOT NULL DEFAULT 0,
    games INTEGER NOT NULL DEFAULT 0,
    points INTEGER NOT NULL DEFAULT 0,
    updated_at INTEGER NOT NULL,
    PRIMARY KEY (identity_key, day)
  );
  CREATE INDEX IF NOT EXISTS daily_stats_day_idx
    ON daily_stats (day, wins, points);
  CREATE TABLE IF NOT EXISTS google_accounts (
    google_sub TEXT PRIMARY KEY,
    identity_key TEXT NOT NULL UNIQUE,
    email TEXT NOT NULL,
    name TEXT NOT NULL DEFAULT '',
    picture TEXT,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  );
  -- Username accounts, shop wallet and XP transfers: the engine uses
  -- these but they were missing here, so getAccountConfig (and the
  -- account dialog / shop) failed with "no such table" on the live
  -- server and the game could not be entered.
  CREATE TABLE IF NOT EXISTS user_accounts (
    username_key TEXT PRIMARY KEY,
    username TEXT NOT NULL,
    identity_key TEXT NOT NULL UNIQUE,
    password_hash TEXT NOT NULL,
    failed_attempts INTEGER NOT NULL DEFAULT 0,
    locked_until INTEGER,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS player_wallet (
    identity_key TEXT PRIMARY KEY,
    xp_balance INTEGER NOT NULL DEFAULT 0,
    owned TEXT NOT NULL DEFAULT '[]',
    equipped TEXT NOT NULL DEFAULT '{}',
    tickets INTEGER NOT NULL DEFAULT 0,
    last_games INTEGER NOT NULL DEFAULT 0,
    last_wins INTEGER NOT NULL DEFAULT 0,
    daily_claim_day TEXT,
    daily_streak INTEGER NOT NULL DEFAULT 0,
    redeemed TEXT NOT NULL DEFAULT '[]',
    coins INTEGER NOT NULL DEFAULT 500,
    season_xp INTEGER NOT NULL DEFAULT 0,
    double_until INTEGER,
    updated_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS xp_transfers (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    from_key TEXT NOT NULL,
    to_key TEXT NOT NULL,
    amount INTEGER NOT NULL,
    created_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS tournament_trophies (
    identity_key TEXT NOT NULL,
    tournament_code TEXT NOT NULL,
    title TEXT NOT NULL,
    points INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL,
    PRIMARY KEY (tournament_code, identity_key)
  );
  CREATE INDEX IF NOT EXISTS tournament_trophies_identity_idx
    ON tournament_trophies (identity_key, created_at);
  -- Poll-path indexes: without them every room/friends/voice poll
  -- scanned whole tables as rows accumulated.
  CREATE INDEX IF NOT EXISTS messages_room_idx ON messages (room_id, id);
  CREATE INDEX IF NOT EXISTS voice_signals_room_idx
    ON voice_signals (room_code, id);
  CREATE INDEX IF NOT EXISTS voice_signals_presence_idx
    ON voice_signals (room_code, kind, created_at);
  CREATE INDEX IF NOT EXISTS rooms_updated_idx ON rooms (updated_at);
  CREATE INDEX IF NOT EXISTS rooms_phase_updated_idx
    ON rooms (phase, updated_at);
  CREATE INDEX IF NOT EXISTS tournaments_updated_idx
    ON tournaments (updated_at);
  CREATE INDEX IF NOT EXISTS friendships_addressee_idx
    ON friendships (addressee_key, status);
`);
for (const ddl of [
  "ALTER TABLE player_stats ADD COLUMN abandoned INTEGER NOT NULL DEFAULT 0",
  "ALTER TABLE player_profiles ADD COLUMN net_slow INTEGER NOT NULL DEFAULT 0",
  "ALTER TABLE player_profiles ADD COLUMN net_at INTEGER",
  "ALTER TABLE player_wallet ADD COLUMN redeemed TEXT NOT NULL DEFAULT '[]'",
  "ALTER TABLE player_wallet ADD COLUMN coins INTEGER NOT NULL DEFAULT 500",
  "ALTER TABLE player_wallet ADD COLUMN season_xp INTEGER NOT NULL DEFAULT 0",
  "ALTER TABLE player_wallet ADD COLUMN double_until INTEGER",
  "ALTER TABLE player_wallet ADD COLUMN daily_claim_day TEXT",
  "ALTER TABLE player_wallet ADD COLUMN daily_streak INTEGER NOT NULL DEFAULT 0"
]) {
  try {
    sqlite.exec(ddl);
  } catch {}
}
function normalizeParam(value) {
  if (value === undefined || value === null)
    return null;
  if (typeof value === "boolean")
    return value ? 1 : 0;
  if (value instanceof Date)
    return value.getTime();
  if (typeof value === "string" || typeof value === "number" || typeof value === "bigint" || value instanceof Uint8Array)
    return value;
  return String(value);
}
var db = drizzle(async (sql, params, method) => {
  const stmt = sqlite.prepare(sql);
  const bound = params.map(normalizeParam);
  if (method === "run") {
    stmt.run(...bound);
    return { rows: [] };
  }
  stmt.setReturnArrays(true);
  const rows = stmt.all(...bound);
  if (method === "get")
    return { rows: rows[0] ?? [] };
  return { rows };
});
var BLOB_KEY_RE = /^(avatars|voice)\/[A-Za-z0-9._-]{8,100}$/;
function blobPath(key) {
  if (!BLOB_KEY_RE.test(key))
    return null;
  return join(BLOB_DIR, key);
}
function loadFcmServiceAccount() {
  const candidates = [
    process.env.GOOGLE_APPLICATION_CREDENTIALS,
    "/etc/secrets/firebase-service-account.json",
    join(ROOT, "firebase-service-account.json"),
    join(DATA_DIR, "firebase-service-account.json")
  ].filter((p) => !!p);
  for (const path of candidates) {
    try {
      if (existsSync(path)) {
        const parsed = JSON.parse(readFileSync(path, "utf8"));
        console.log("FCM: service account loaded from secret file");
        return parsed;
      }
    } catch {
      console.error("FCM: service account file could not be parsed");
      return null;
    }
  }
  const inline = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
  if (inline) {
    try {
      const parsed = JSON.parse(inline);
      console.log("FCM: service account loaded from env");
      return parsed;
    } catch {
      console.error("FCM: FIREBASE_SERVICE_ACCOUNT_JSON is not valid JSON");
      return null;
    }
  }
  console.log("FCM: no service account found — Android push off");
  return null;
}
var fcmServiceAccount2 = loadFcmServiceAccount();
var googleClientId2 = process.env.GOOGLE_CLIENT_ID?.trim() || null;
console.log(googleClientId2 ? "Google sign-in: GOOGLE_CLIENT_ID set — Gmail account on" : "Google sign-in: no GOOGLE_CLIENT_ID — Gmail account off");
var ctx = {
  fcmServiceAccount: fcmServiceAccount2,
  googleClientId: googleClientId2,
  db: () => db,
  blobs: {
    async put(key, bytes) {
      const path = blobPath(key);
      if (!path)
        throw new Error("invalid blob key");
      mkdirSync(dirname(path), { recursive: true });
      writeFileSync(path, bytes);
    },
    async head(key) {
      const path = blobPath(key);
      if (!path || !existsSync(path))
        return null;
      return { size: statSync(path).size };
    },
    async getUrl(key) {
      return `/blobs/${key}`;
    }
  },
  viewer: null,
  invalidateQueries: () => {}
};
var MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json",
  ".webmanifest": "application/manifest+json",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
  ".gif": "image/gif",
  ".mp4": "video/mp4",
  ".webm": "audio/webm",
  ".m4a": "audio/mp4",
  ".ogg": "audio/ogg",
  ".mp3": "audio/mpeg"
};
var CORS_HEADERS = {
  "access-control-allow-origin": "*",
  "access-control-allow-methods": "GET, POST, OPTIONS",
  "access-control-allow-headers": "content-type, x-request-id",
  "access-control-max-age": "86400"
};
function sendJson(res, status, body) {
  try {
    const text = JSON.stringify(body);
    res.writeHead(status, {
      "content-type": "application/json; charset=utf-8",
      "x-content-type-options": "nosniff",
      "cache-control": "no-store",
      ...CORS_HEADERS
    });
    res.end(text);
  } catch {}
}
function readBody(req, limit) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on("data", (chunk) => {
      size += chunk.length;
      if (size > limit) {
        reject(new Error("body too large"));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    req.on("error", reject);
  });
}
async function handleAction(req, res) {
  let payload;
  try {
    payload = JSON.parse(await readBody(req, 3000000));
  } catch {
    sendJson(res, 400, { error: "তথ্য ঠিকমতো আসেনি — আবার চেষ্টা করো" });
    return;
  }
  const name = typeof payload.action === "string" ? payload.action : "";
  const def = Actions[name];
  if (!def) {
    sendJson(res, 404, { error: "এই কাজটা পাওয়া যায়নি" });
    return;
  }
  let args;
  try {
    args = def.request.parse(payload.args ?? {});
  } catch {
    sendJson(res, 400, { error: "তথ্য ঠিকমতো আসেনি — আবার চেষ্টা করো" });
    return;
  }
  try {
    const result = await def.handler(ctx, args);
    sendJson(res, 200, { data: def.response.parse(result) });
  } catch (e) {
    const message = e instanceof Error ? e.message : "";
    if (message && message.length <= 300 && /[\u0980-\u09FF]/.test(message)) {
      sendJson(res, 400, { error: message });
    } else {
      console.error(`action ${name} failed:`, e);
      sendJson(res, 500, { error: "সার্ভারে সমস্যা হলো — আবার চেষ্টা করো" });
    }
  }
}
var GZIP_EXTS = new Set([".html", ".js", ".css", ".json", ".webmanifest", ".svg"]);
var gzipCache = new Map;
function serveFile(req, res, path, cache, extra = {}) {
  let body;
  try {
    body = readFileSync(path);
  } catch {
    sendJson(res, 404, { error: "পাওয়া যায়নি" });
    return;
  }
  const ext = extname(path).toLowerCase();
  const wantsGzip = GZIP_EXTS.has(ext) && body.length > 256 && /\bgzip\b/.test(req.headers["accept-encoding"] ?? "");
  let encoding = {};
  if (wantsGzip) {
    let compressed = gzipCache.get(path);
    if (!compressed) {
      compressed = gzipSync(body, { level: 9 });
      gzipCache.set(path, compressed);
    }
    body = compressed;
    encoding = { "content-encoding": "gzip", vary: "accept-encoding" };
  }
  res.writeHead(200, {
    "content-type": MIME[ext] ?? "application/octet-stream",
    "content-length": body.length,
    "x-content-type-options": "nosniff",
    "cache-control": cache,
    ...CORS_HEADERS,
    ...extra,
    ...encoding
  });
  res.end(req.method === "HEAD" ? undefined : body);
}
var server = createServer((req, res) => {
  try {
    handleRequest(req, res);
  } catch (e) {
    console.error("request failed:", e);
    if (!res.headersSent)
      sendJson(res, 500, { error: "সার্ভারে সমস্যা হলো — আবার চেষ্টা করো" });
    else
      res.end();
  }
});
function handleRequest(req, res) {
  const url = new URL(req.url ?? "/", "http://localhost");
  let path;
  try {
    path = decodeURIComponent(url.pathname);
  } catch {
    sendJson(res, 400, { error: "ঠিকানাটা ঠিক নেই" });
    return;
  }
  if (req.method === "OPTIONS") {
    res.writeHead(204, CORS_HEADERS);
    res.end();
    return;
  }
  if (path === "/healthz") {
    res.writeHead(200, { "content-type": "text/plain", ...CORS_HEADERS });
    res.end("ok");
    return;
  }
  if (path === "/actions" && req.method === "POST") {
    handleAction(req, res);
    return;
  }
  if (path === "/_viewer" || path.startsWith("/_viewer/")) {
    sendJson(res, 404, { error: { code: "viewer_unavailable" } });
    return;
  }
  if (path.startsWith("/blobs/")) {
    const file = blobPath(path.slice("/blobs/".length));
    if (file && existsSync(file)) {
      serveFile(req, res, file, "public, max-age=31536000, immutable", {
        "content-security-policy": "sandbox"
      });
    } else {
      sendJson(res, 404, { error: "ছবিটা পাওয়া যায়নি" });
    }
    return;
  }
  if (req.method === "GET" || req.method === "HEAD") {
    const relative = normalize(path).replace(/^(\.\.[/\\])+/, "");
    const file = join(PUBLIC_DIR, relative);
    if ((file === PUBLIC_DIR || file.startsWith(PUBLIC_DIR + "/")) && existsSync(file) && statSync(file).isFile()) {
      const cache = relative.startsWith("/assets/") ? "public, max-age=31536000, immutable" : "no-cache";
      serveFile(req, res, file, cache);
      return;
    }
    serveFile(req, res, join(PUBLIC_DIR, "index.html"), "no-cache");
    return;
  }
  sendJson(res, 405, { error: "method not allowed" });
}
var port = Number(process.env.PORT ?? 1e4);
server.listen(port, "0.0.0.0", () => {
  console.log(`UNO Multiplayer listening on port ${port}`);
});
var actionDefs = Actions;
var DRIVER_KEY = "server-driver-0001";
var driving = false;
async function driveGames() {
  if (driving)
    return;
  driving = true;
  try {
    const roomRows = sqlite.prepare("SELECT code, state FROM rooms WHERE phase = 'playing' LIMIT 50").all();
    for (const row of roomRows) {
      try {
        const state = JSON.parse(row.state);
        if (state.phase !== "playing" || !Array.isArray(state.players))
          continue;
        const current = state.players[state.turn ?? -1];
        if (!current)
          continue;
        if (current.isBot || current.left) {
          await actionDefs.advanceBot?.handler(ctx, {
            clientKey: DRIVER_KEY,
            code: row.code,
            eventSeq: state.eventSeq ?? 0
          });
        } else if (state.turnDeadline !== null && state.turnDeadline !== undefined && Date.now() > state.turnDeadline + 400) {
          await actionDefs.timeoutTurn?.handler(ctx, {
            clientKey: DRIVER_KEY,
            code: row.code,
            eventSeq: state.eventSeq ?? 0
          });
        }
      } catch {}
    }
    const tRows = sqlite.prepare("SELECT code FROM tournaments WHERE phase = 'playing' LIMIT 20").all();
    for (const row of tRows) {
      try {
        await actionDefs.getTournament?.handler(ctx, {
          clientKey: DRIVER_KEY,
          code: row.code
        });
      } catch {}
    }
  } catch {} finally {
    driving = false;
  }
}
setInterval(() => void driveGames(), 2500);
