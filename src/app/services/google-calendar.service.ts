
import { Injectable } from '@angular/core';
import { SupabaseService } from './supabase.service';

@Injectable({
  providedIn: 'root'
})
export class GoogleCalendarService {

  constructor(private supabaseService: SupabaseService) {}

  // Check whether the current user has connected Google Calendar
  async isGoogleCalendarConnected(): Promise<boolean> {

    const { data: userData, error: userError } =
      await this.supabaseService.supabase.auth.getUser();

    if (userError || !userData.user) {
      return false;
    }

    const { data, error } =
      await this.supabaseService.supabase
        .from('google_calendar_connections')
        .select('user_id')
        .eq('user_id', userData.user.id)
        .maybeSingle();

    if (error) {
      throw new Error(error.message);
    }

    return !!data;
  }

  // Connect the user's Google account
  async connectGoogleCalendar(): Promise<void> {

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

  // Get calendar events
  async getCalendarEvents(
    timeMin: string,
    timeMax: string
  ) {

    const { data, error } =
      await this.supabaseService.supabase.functions.invoke(
        'get-calendar-events',
        {
          method: 'POST',
          body: {
            timeMin,
            timeMax
          }
        }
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
