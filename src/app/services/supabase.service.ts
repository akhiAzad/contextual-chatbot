import { Injectable } from '@angular/core';
import { createClient, SupabaseClient } from '@supabase/supabase-js';
import { SUPABASE_CONFIG } from '../config/supabase.config';

@Injectable({
  providedIn: 'root'
})
export class SupabaseService {

  supabase: SupabaseClient;

  constructor() {
    this.supabase = createClient(
      SUPABASE_CONFIG.url,
      SUPABASE_CONFIG.publishableKey
    );
  }

  async signUp(email: string, password: string) {
    return await this.supabase.auth.signUp({
      email,
      password,
      options: {
        emailRedirectTo: 'http://localhost:4200'
      }
    });
  }

  async signIn(email: string, password: string) {
    return await this.supabase.auth.signInWithPassword({
      email,
      password
    });
  }

  async signInWithGoogle() {
    return await this.supabase.auth.signInWithOAuth({
      provider: 'google',
      options: {
        redirectTo: 'http://localhost:4200'
      }
    });
  }

  async signOut() {
    return await this.supabase.auth.signOut();
  }

  async getCurrentUser() {
    const { data, error } = await this.supabase.auth.getUser();

    if (error) {
      return null;
    }

    return data.user;
  }

  // DATABASE OPERATIONS
  async getConversations() {
    return await this.supabase
      .from('conversations')
      .select('*')
      .order('created_at', { ascending: false });
  }

  // Get messages belonging to one conversation
  async getMessages(conversationId: string) {
    return await this.supabase
      .from('messages')
      .select('*')
      .eq('conversation_id', conversationId)
      .order('position', { ascending: true });
  }

  // Create a new conversation
  async createConversation(title: string) {
    const user = await this.getCurrentUser();

    if (!user) {
      throw new Error('User is not authenticated.');
    }

    return await this.supabase
      .from('conversations')
      .insert({
        user_id: user.id,
        title
      })
      .select()
      .single();
  }

  // Save a message
  async addMessage(
    conversationId: string,
    role: 'user' | 'assistant',
    content: string,
    position: number
  ) {
    return await this.supabase
      .from('messages')
      .insert({
        conversation_id: conversationId,
        role,
        content,
        position
      });
  }

  async updateConversationSummary(
    conversationId: string,
    summary: string,
    summarizedCount: number
  ) {
    return await this.supabase
      .from('conversations')
      .update({
        summary,
        summarized_count: summarizedCount
      })
      .eq('id', conversationId);
  }

  async deleteConversation(conversationId: string) {
    return await this.supabase
      .from('conversations')
      .delete()
      .eq('id', conversationId);
  }

}
