
import { Injectable } from '@angular/core';
import { SupabaseService } from './supabase.service';

@Injectable({
  providedIn: 'root'
})
export class DatabaseToolService {

  constructor(private supabaseService: SupabaseService) {}
  private allowedColumns: Record<string, string[]> = {
    departments: ['dept_id', 'dept_name', 'building'],

    students: [
      'student_id',
      'full_name',
      'email',
      'enrollment_year',
      'dept_id'
    ],

    courses: [
      'course_id',
      'course_code',
      'title',
      'dept_id'
    ],

    enrollments: [
      'student_id',
      'course_id',
      'semester',
      'grade'
    ]
  };

  // Route the tool request
  async executeTool(
    toolName: string,
    args: Record<string, unknown>
  ): Promise<unknown> {

    if (toolName === 'readDatabase') {
      return this.readDatabase(args);
    }

    if (toolName === 'insertDatabase') {
      return this.insertDatabase(args);
    }

    throw new Error(`Unknown database tool: ${toolName}`);
  }

  // Read database records
  async readDatabase(args: Record<string, unknown>): Promise<unknown> {

    const supabase = this.supabaseService.supabase;

    const table = args['table'];
    const operation = args['operation'];

    if (typeof table !== 'string' || !this.allowedColumns[table]) {
      throw new Error('Invalid table name');
    }

    //count
    if (operation === 'count') {

      const { count, error } = await supabase
        .from(table)
        .select('*', { count: 'exact', head: true });

      if (error) throw error;

      return { total_records: count };
    }

    //select
    if (operation !== 'select') {
      throw new Error('Unsupported read operation');
    }

    const requestedColumns = args['columns'];

    let columns = '*';

    if (requestedColumns !== undefined) {

      if (
        !Array.isArray(requestedColumns) ||
        !requestedColumns.every(column => typeof column === 'string')
      ) {
        throw new Error('Invalid columns');
      }

      const validColumns = requestedColumns as string[];

      for (const column of validColumns) {
        if (!this.allowedColumns[table].includes(column)) {
          throw new Error(`Invalid column: ${column}`);
        }
      }

      columns = validColumns.join(',');
    }

    let query = supabase
      .from(table)
      .select(columns);


      //filter
    const filters = args['filters'];

    if (filters !== undefined) {

      if (!Array.isArray(filters)) {
        throw new Error('Invalid filters');
      }

      for (const filter of filters) {

        if (
          typeof filter !== 'object' ||
          filter === null ||
          !('column' in filter) ||
          !('operator' in filter) ||
          !('value' in filter)
        ) {
          throw new Error('Invalid filter format');
        }

        const { column, operator, value } = filter;

        if (
          typeof column !== 'string' ||
          !this.allowedColumns[table].includes(column)
        ) {
          throw new Error('Invalid filter column');
        }

        switch (operator) {
          case 'eq':
            query = query.eq(column, value);
            break;

          case 'neq':
            query = query.neq(column, value);
            break;

          case 'gt':
            query = query.gt(column, value);
            break;

          case 'gte':
            query = query.gte(column, value);
            break;

          case 'lt':
            query = query.lt(column, value);
            break;

          case 'lte':
            query = query.lte(column, value);
            break;

          case 'ilike':
            if (typeof value !== 'string') {
              throw new Error('ilike requires a string value');
            }
            query = query.ilike(column, value);
            break;

          default:
            throw new Error('Unsupported filter operator');
        }
      }
    }

    const { data, error } = await query;

    if (error) throw error;

    return data;
  }

  // Insert new record
  async insertDatabase(args: Record<string, unknown>): Promise<unknown> {

    const supabase = this.supabaseService.supabase;

    const table = args['table'];
    const record = args['record'];

    if (typeof table !== 'string' || !this.allowedColumns[table]) {
      throw new Error('Invalid table name');
    }

    if (
      typeof record !== 'object' ||
      record === null ||
      Array.isArray(record)
    ) {
      throw new Error('Invalid record');
    }

    for (const column of Object.keys(record)) {
      if (!this.allowedColumns[table].includes(column)) {
        throw new Error(`Invalid insert column: ${column}`);
      }
    }

    const { data, error } = await supabase
      .from(table)
      .insert(record)
      .select();

    if (error) throw error;

    return data;
  }
}
