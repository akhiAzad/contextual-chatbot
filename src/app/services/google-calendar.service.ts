
import { Injectable } from '@angular/core';
import { SupabaseService } from './supabase.service';

@Injectable({
  providedIn: 'root'
})
export class GoogleCalendarService {

  constructor(private supabaseService: SupabaseService) {}

  // Connect the user's Google account
  async connectGoogleCalendar() {
    const { data, error } =
      await this.supabaseService.supabase.functions.invoke(
        'google-calendar-connect',
        { method: 'POST' }
      );

    if (error) {
      throw new Error(error.message);
    }

    if (data.error) {
      throw new Error(data.error);
    }

    window.location.href = data.url;
  }

  // Get today's calendar events
  async getTodayEvents() {
    const { data, error } =
      await this.supabaseService.supabase.functions.invoke(
        'get-calendar-events',
        { method: 'POST' }
      );

    if (error) {
      throw new Error(error.message);
    }

    if (data.error) {
      throw new Error(data.error);
    }

    return data.events;
  }
}
