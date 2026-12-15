import { Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable } from 'rxjs';

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
  timestamp?: string;
}

export interface OllamaResponse {
  message: ChatMessage;
  done: boolean;
}

@Injectable({
  providedIn: 'root'
})
export class ChatService {

  private apiUrl = '/ollama/api/chat';

  constructor(private http: HttpClient) {}

  // Generate a normal chatbot response


sendMessage(
  messages: ChatMessage[],
  retrievedContext: string = ''
): Observable<OllamaResponse> {

  const systemMessage: ChatMessage = {
    role: 'system',
    content: `
You are llama3.2:latest, a helpful AI assistant.

You may receive two types of additional information:

1. DOCUMENT CONTEXT:
This comes from the user's RAG knowledge base.
Use it when answering questions about documents.

2. GOOGLE CALENDAR CONTEXT:
This contains the user's actual calendar events.
Use it when answering questions about schedules,
meetings, appointments, and daily tasks.

IMPORTANT RULES:
- Use the relevant context to answer the user's question.
- Do not confuse document information with calendar information.
- If calendar events are provided, use them to answer schedule questions.
- If document information is missing, say you could not find it in the documents.
- Never invent events or document facts.

RETRIEVED INFORMATION:
${retrievedContext || 'No additional information available.'}
`
  };

  return this.http.post<OllamaResponse>(
    this.apiUrl,
    {
      model: 'llama3.2:latest',
      messages: [
        systemMessage,
        ...messages
      ],
      stream: false
    }
  );
}



  // Generate & update conversation memory
  summarizeMessages(
    previousSummary: string,
    oldMessages: ChatMessage[]
  ): Observable<OllamaResponse> {

    const conversationText = oldMessages
      .map(message =>
        `${message.role}: ${message.content}`
      )
      .join('\n\n');

    const prompt = `
Update the running summary of a conversation.

PREVIOUS SUMMARY:
${previousSummary || 'No previous summary.'}

NEW CONVERSATION MESSAGES:
${conversationText}

Instructions:
- Preserve important facts about the user.
- Preserve names, preferences, goals and decisions.
- Preserve useful technical context.
- Preserve unresolved questions.
- Combine the previous summary with new information.
- Do not invent information.
- Remove unnecessary repetition.
- Keep the summary concise, ideally under 200 words.
- Return only the updated summary.
`;

    return this.http.post<OllamaResponse>(
      this.apiUrl,
      {
        model:'llama3.2:latest',
        messages: [
          {
            role: 'system',
            content: 'You are a conversation memory summarizer.'
          },
          {
            role: 'user',
            content: prompt
          }
        ],
        stream: false
      }
    );
  }
}
