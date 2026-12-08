
import { Injectable } from '@angular/core';

@Injectable({
  providedIn: 'root'
})
export class ToolService {

  calculate(expression: string): number {

    if (!/^[0-9+\-*/().%\s]+$/.test(expression)) {
      throw new Error('Invalid mathematical expression');
    }

    // Evaluate the expression
    const result = Function(`"use strict"; return (${expression})`)();

    if (!Number.isFinite(result)) {
      throw new Error('Invalid calculation result');
    }

    return result;
  }
}
