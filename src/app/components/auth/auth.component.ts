
import { Component } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { SupabaseService } from '../../services/supabase.service';

@Component({
  selector: 'app-auth',
  standalone: true,
  imports: [CommonModule, FormsModule],
  templateUrl: './auth.component.html',
  styleUrl: './auth.component.css'
})
export class AuthComponent {

  isLogin = true;

  email = '';
  password = '';

  loading = false;
  errorMessage = '';
  successMessage = '';

  constructor(private supabaseService: SupabaseService) {}

  async submitForm() {
    this.errorMessage = '';
    this.successMessage = '';

    if (!this.email || !this.password) {
      this.errorMessage = 'Please enter your email and password.';
      return;
    }

    this.loading = true;

    try {
      if (this.isLogin) {
        const { data, error } =
          await this.supabaseService.signIn(
            this.email,
            this.password
          );

        if (error) throw error;

        this.successMessage = 'Login successful!';
        console.log('Logged in user:', data.user);

      } else {
        const { data, error } =
          await this.supabaseService.signUp(
            this.email,
            this.password
          );

        if (error) throw error;

        if (data.session) {
          this.successMessage = 'Account created successfully!';
        } else {
          this.successMessage =
            'Account created! Please check your email to confirm your account.';
        }
      }

    } catch (error: unknown) {
      this.errorMessage =
        error instanceof Error
          ? error.message
          : 'Something went wrong.';
    } finally {
      this.loading = false;
    }
  }

  toggleMode() {
    this.isLogin = !this.isLogin;
    this.errorMessage = '';
    this.successMessage = '';
  }
}
