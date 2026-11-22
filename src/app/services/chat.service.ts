
import { Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable } from 'rxjs';

export interface ChatMessage {
  role: 'user' | 'assistant';
  content: string;
  timestamp?: string;
}

interface OllamaResponse {
  message: ChatMessage;
  done: boolean;
}

@Injectable({
  providedIn: 'root'
})
export class ChatService {
  private apiUrl = '/ollama/api/chat';

  constructor(private http: HttpClient) {}

  sendMessage(
    messages: ChatMessage[]
  ): Observable<OllamaResponse> {
    return this.http.post<OllamaResponse>(
      this.apiUrl,
      {
        model: 'gemma3:1b',
        messages,
        stream: false
      }
    );
  }
}
