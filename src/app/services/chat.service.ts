
import { Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable, of, from, switchMap } from 'rxjs';
import { ToolService } from './tool.service';
import { GoogleCalendarService } from './google-calendar.service';
import { DatabaseToolService } from './database-tool.service';
import { environment } from '../../environments/environment';

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant' | 'tool';
  content: string;
  timestamp?: string;
  tool_name?: string;

  tool_calls?: {
    id?: string;
    function: {
      name: string;
      arguments: Record<string, unknown>;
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

  private apiUrl = environment.ollamaUrl;

  constructor(
    private http: HttpClient,
    private toolService: ToolService,
    private googleCalendarService: GoogleCalendarService,
    private databaseToolService: DatabaseToolService
  ) {}

  sendMessage(
    messages: ChatMessage[],
    retrievedContext: string = ''
  ): Observable<OllamaResponse> {

    const systemMessage: ChatMessage = {
      role: 'system',
      content: `
You are a helpful AI assistant.

You have access to the following tools.

1. CALCULATOR TOOL: calculate

Use this tool when the user requests a mathematical calculation.

Examples:
- What is 250 multiplied by 35?
- Calculate 15% of 800.
- What is 500 minus 175?
- What is the square root of 144?

Do not use it for factual questions or general explanations.

2. GOOGLE CALENDAR TOOL: get_today_events

Use this tool when the user asks about their Google Calendar events scheduled for TODAY.

Examples:
- What meetings do I have today?
- What is my next event today?
- Do I have any appointments today?
- Show me today's calendar events.

Do not use this tool for unrelated questions.

The calendar tool currently retrieves today's events only.

3. DATABASE READ TOOL: readDatabase

Use this tool when the user asks questions that require reading information from the database.

You can:
- Retrieve records from a table.
- Select specific columns.
- Filter records.
- Count records.

Available tables and columns:

departments:
- dept_id
- dept_name
- building

students:
- student_id
- full_name
- email
- enrollment_year
- dept_id

courses:
- course_id
- course_code
- title
- dept_id

enrollments:
- student_id
- course_id
- semester
- grade

Use operation "count" to count records.

Use operation "select" to retrieve records.

For filtering, use:
- eq: equal
- neq: not equal
- gt: greater than
- gte: greater than or equal
- lt: less than
- lte: less than or equal
- ilike: case-insensitive text matching

Examples:
- How many students are there?
- Show all courses.
- Find students enrolled in 2024.
- Show students whose names contain Nadia.
- Find students with grade A.

4. DATABASE INSERT TOOL: insertDatabase

Use this tool when the user explicitly requests inserting a new record into the database.

Provide:
- table: the table name.
- record: an object containing the columns and values to insert.

Do not invent missing information.
Ask the user for missing required information before inserting.

IMPORTANT DATABASE RULES:
- Never invent database records or query results.
- Use readDatabase to retrieve actual database information.
- Use insertDatabase only when the user explicitly requests an insertion.
- Never attempt to modify or delete records.
- Database permissions are enforced by Supabase.

GENERAL INSTRUCTIONS:
- Decide which tool is necessary based on the user's question.
- You may call one or multiple tools, or none.
- After receiving tool results, use them to answer the user.
- Do not invent tool results.
- If information is unavailable, explain that clearly.

DOCUMENT CONTEXT:
Use this information when relevant to questions about the user's documents.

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
        description: "Get the authenticated user's Google Calendar events scheduled for today.",
        parameters: {
          type: 'object',
          properties: {},
          required: []
        }
      }
    };

    // Tool 3: Read Database

    const readDatabaseTool = {
      type: 'function',
      function: {
        name: 'readDatabase',
        description: 'Read, search, filter, or count records in the database.',
        parameters: {
          type: 'object',
          properties: {
            table: {
              type: 'string',
              enum: [
                'departments',
                'students',
                'courses',
                'enrollments'
              ],
              description: 'The database table to read.'
            },
            operation: {
              type: 'string',
              enum: ['select', 'count'],
              description: 'Whether to retrieve records or count them.'
            },
            columns: {
              type: 'array',
              items: {
                type: 'string'
              },
              description: 'Columns to retrieve. Only needed for select.'
            },
            filters: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  column: {
                    type: 'string',
                    description: 'Column to filter.'
                  },
                  operator: {
                    type: 'string',
                    enum: ['eq', 'neq', 'gt', 'gte', 'lt', 'lte', 'ilike']
                  },
                  value: {
                    description: 'Value to compare against.'
                  }
                },
                required: ['column', 'operator', 'value']
              },
              description: 'Optional filters for selecting records.'
            }
          },
          required: ['table', 'operation']
        }
      }
    };

    // Tool 4: Insert Database

    const insertDatabaseTool = {
      type: 'function',
      function: {
        name: 'insertDatabase',
        description: 'Insert one new record into a database table.',
        parameters: {
          type: 'object',
          properties: {
            table: {
              type: 'string',
              enum: [
                'departments',
                'students',
                'courses',
                'enrollments'
              ],
              description: 'The table where the record should be inserted.'
            },
            record: {
              type: 'object',
              description: 'The new record containing column names and values.'
            }
          },
          required: ['table', 'record']
        }
      }
    };

    // Send available tools to Ollama.

    return this.http.post<OllamaResponse>(
      this.apiUrl,
      {
        model: environment.ollamaModel,
        messages: [
          systemMessage,
          ...messages
        ],
        tools: [
          calculatorTool,
          calendarTool,
          readDatabaseTool,
          insertDatabaseTool
        ],
        stream: false
      }
    ).pipe(

      switchMap(response => {

        const toolCalls = response.message.tool_calls;

        // No tool requested.

        if (!toolCalls || toolCalls.length === 0) {
          return of(response);
        }

        // Execute requested tools.

        const executeToolCalls = async (): Promise<ChatMessage[]> => {

          const results = await Promise.all(

            toolCalls.map(async toolCall => {

              let result: string;

              try {

                const toolName = toolCall.function.name;
                const args = toolCall.function.arguments;

                if (toolName === 'calculate') {

                  const expression = args['expression'];

                  if (typeof expression !== 'string' || !expression) {
                    throw new Error('Invalid calculator expression');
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

                } else if (
                  toolName === 'readDatabase' ||
                  toolName === 'insertDatabase'
                ) {

                  const databaseResult =
                    await this.databaseToolService.executeTool(
                      toolName,
                      args
                    );

                  result = JSON.stringify(databaseResult ?? null);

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

        // Send tool results back to Ollama.

        return from(executeToolCalls()).pipe(

          switchMap(toolResults => {

            return this.http.post<OllamaResponse>(
              this.apiUrl,
              {
                model: environment.ollamaModel,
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
        model: environment.ollamaModel,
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
