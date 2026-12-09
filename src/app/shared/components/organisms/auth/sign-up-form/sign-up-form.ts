import { Component } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import { AuthService } from '../../../../../core/services/auht.service';
import { Icon } from '../../../atoms/icon/icons';
import { LanguageSwitch } from '../../../molecules/language-switch/language-switch';
import { ThemeSwitch } from '../../../molecules/theme-switch/theme-switch';

@Component({
  selector: 'app-sign-up-form',
  imports: [FormsModule, Icon, RouterLink, TranslatePipe, LanguageSwitch, ThemeSwitch],
  templateUrl: './sign-up-form.html',
  styleUrl: './sign-up-form.css',
})
export class SignUpForm {
  constructor(public authService: AuthService) { }

  name: string = '';
  email: string = '';
  password: string = '';
  confirmPassword: string = "";
  passwInc: boolean = false;
  submitting = false;
  errorKey: string | null = null;

  async signUp(email: string, password: string, confirmPassword: string, name: string) {
    this.errorKey = null;
    this.passwInc = false;
    if (!email || !password || !name) {
      this.errorKey = 'AUTH.REQUIRED_FIELDS';
      return;
    }
    if (password !== confirmPassword) {
      this.passwInc = true;
      return;
    }
    this.submitting = true;
    try {
      await this.authService.signUp(name, email, password);
    } catch (error) {
      console.log(error);
      this.errorKey = 'AUTH.SIGNUP_ERROR';
    } finally {
      this.submitting = false;
    }
  }
}
