
import { Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable, of, from, switchMap } from 'rxjs';
import { ToolService } from './tool.service';
import { GoogleCalendarService } from './google-calendar.service';

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant' | 'tool';
  content: string;
  timestamp?: string;
  tool_name?: string;

  tool_calls?: {
    id?: string;
    function: {
      name: string;
      arguments: {
        expression?: string;
      };
    };
  }[];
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

  constructor(
    private http: HttpClient,
    private toolService: ToolService,
    private googleCalendarService: GoogleCalendarService
  ) {}

  sendMessage(
    messages: ChatMessage[],
    retrievedContext: string = ''
  ): Observable<OllamaResponse> {

    const systemMessage: ChatMessage = {
      role: 'system',
      content: `
You are llama3.2:latest, a helpful AI assistant.

You have access to the following tools.

1. CALCULATOR TOOL: calculate

Use this tool when the user requests a mathematical
calculation.

Examples:
- What is 250 multiplied by 35?
- Calculate 15% of 800.
- What is 500 minus 175?
- What is the square root of 144?

Do not use it for factual questions or general explanations.

2. GOOGLE CALENDAR TOOL: get_today_events

Use this tool when the user asks about their Google
Calendar events scheduled for TODAY.

Examples:
- What meetings do I have today?
- What is my next event today?
- Do I have any appointments today?
- Show me today's calendar events.

Do not use this tool for general questions or questions
unrelated to the user's calendar.

IMPORTANT:
- You decide which tool is necessary based on the user's question.
- You may call the calculator, the calendar tool, or neither.
- Do not invent tool results.
- After receiving a tool result, use it to answer the user.
- If the requested information is unavailable, explain that clearly.
- The calendar tool currently retrieves today's events only.

DOCUMENT CONTEXT:
Use this information when relevant to questions about
the user's documents.

${retrievedContext || 'No relevant document information available.'}
`
    };

    // Tool 1: Calculator

    const calculatorTool = {
      type: 'function',
      function: {
        name: 'calculate',
        description: 'Calculate a mathematical expression.',
        parameters: {
          type: 'object',
          properties: {
            expression: {
              type: 'string',
              description: 'Mathematical expression, such as 250*35 or 15/100*800'
            }
          },
          required: ['expression']
        }
      }
    };

    // Tool 2: Google Calendar

    const calendarTool = {
      type: 'function',
      function: {
        name: 'get_today_events',
        description: "Get the authenticated user's Google Calendar events scheduled for today. Use this for questions about today's meetings, appointments, and schedule.",
        parameters: {
          type: 'object',
          properties: {},
          required: []
        }
      }
    };

    // Send both tools to Ollama.
    // Ollama decides which tool, if any, should be called.

    return this.http.post<OllamaResponse>(
      this.apiUrl,
      {
        model: 'llama3.2:latest',
        messages: [
          systemMessage,
          ...messages
        ],
        tools: [
          calculatorTool,
          calendarTool
        ],
        stream: false
      }
    ).pipe(

      switchMap(response => {

        const toolCalls = response.message.tool_calls;

        // No tool requested. Return the normal response.

        if (!toolCalls || toolCalls.length === 0) {
          return of(response);
        }

        // Execute the tools requested by Ollama.

        const executeToolCalls = async (): Promise<ChatMessage[]> => {

          const results = await Promise.all(

            toolCalls.map(async toolCall => {

              let result: string;

              try {

                const toolName = toolCall.function.name;

                if (toolName === 'calculate') {

                  const expression =
                    toolCall.function.arguments.expression;

                  if (!expression) {
                    throw new Error('Missing mathematical expression');
                  }

                  if (!/^[0-9+\-*/().%^%\s]+$/.test(expression)) {
                    throw new Error(
                      'Calculator only accepts mathematical expressions'
                    );
                  }

                  const answer =
                    this.toolService.calculate(expression);

                  result = String(answer);

                } else if (toolName === 'get_today_events') {

                  const events =
                    await this.googleCalendarService.getTodayEvents();

                  result = JSON.stringify(events);

                } else {

                  throw new Error(`Unknown tool: ${toolName}`);

                }

              } catch (error) {

                result = error instanceof Error
                  ? `Tool error: ${error.message}`
                  : 'Tool execution failed';

              }

              return {
                role: 'tool' as const,
                tool_name: toolCall.function.name,
                content: result
              };

            })

          );

          return results;
        };

        // Wait for tool execution, then send results back to Ollama.

        return from(executeToolCalls()).pipe(

          switchMap(toolResults => {

            return this.http.post<OllamaResponse>(
              this.apiUrl,
              {
                model: 'llama3.2:latest',
                messages: [
                  systemMessage,
                  ...messages,
                  response.message,
                  ...toolResults
                ],
                stream: false
              }
            );

          })

        );

      })

    );
  }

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
        model: 'llama3.2:latest',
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
