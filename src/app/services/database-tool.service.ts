import { Injectable } from '@angular/core';
import { SupabaseService } from './supabase.service';

@Injectable({
  providedIn: 'root'
})
export class DatabaseToolService {

  constructor(private supabaseService: SupabaseService) {}

  async executeTool(args: {
    action: string;
    department?: string;
  }): Promise<unknown> {

    const supabase = this.supabaseService.supabase;

    // Count all students
    if (args.action === 'count_students') {
      const { count, error } = await supabase
        .from('students')
        .select('*', { count: 'exact', head: true });

      if (error) throw error;

      return { total_students: count };
    }

    //List students,by department
    if (args.action === 'list_students') {

      let query = supabase
        .from('students')
        .select(`
          student_id,
          full_name,
          email,
          enrollment_year,
          departments(dept_name)
        `);

      if (args.department) {
        const { data: department, error } = await supabase
          .from('departments')
          .select('dept_id')
          .ilike('dept_name', args.department)
          .maybeSingle();

        if (error) throw error;

        if (!department) {
          return [];
        }

        query = supabase
          .from('students')
          .select(`
            student_id,
            full_name,
            email,
            enrollment_year,
            departments(dept_name)
          `)
          .eq('dept_id', department.dept_id);
      }

      const { data, error } = await query;

      if (error) throw error;

      return data;
    }

    throw new Error(`Unknown database action: ${args.action}`);
  }
}