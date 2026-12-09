import { Component } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import { AuthService } from '../../../../../core/services/auht.service';
import { Icon } from '../../../atoms/icon/icons';
import { LanguageSwitch } from '../../../molecules/language-switch/language-switch';
import { ThemeSwitch } from '../../../molecules/theme-switch/theme-switch';

@Component({
  selector: 'app-log-in-form',
  imports: [FormsModule, RouterLink, TranslatePipe, Icon, LanguageSwitch, ThemeSwitch],
  templateUrl: './log-in-form.html',
  styleUrl: './log-in-form.css',
})
export class LogInForm {
  constructor(public authService: AuthService, private router: Router) { }

  rememberMe: boolean = false;
  email: string = '';
  password: string = '';
  submitting = false;
  errorKey: string | null = null;

  async logIn(email: string, password: string): Promise<void> {
    this.errorKey = null;
    if (!email || !password) {
      this.errorKey = 'AUTH.REQUIRED_FIELDS';
      return;
    }
    this.submitting = true;
    try {
      await this.authService.logIn(email, password);
      this.router.navigate(['']);
    } catch (error) {
      console.log(error);
      this.errorKey = 'AUTH.LOGIN_ERROR';
    } finally {
      this.submitting = false;
    }
  }
}
