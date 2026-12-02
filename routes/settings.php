<?php

use App\Http\Controllers\Settings\PasswordController;
use App\Http\Controllers\Settings\ProfileController;
use App\Http\Controllers\SettingsEmpresaController;
use Illuminate\Support\Facades\Route;
use Inertia\Inertia;

Route::middleware('auth')->group(function () {
    Route::redirect('settings', '/settings/profile');

    Route::get('settings/profile', [ProfileController::class, 'edit'])->name('profile.edit');
    Route::patch('settings/profile', [ProfileController::class, 'update'])->name('profile.update');
    Route::delete('settings/profile', [ProfileController::class, 'destroy'])->name('profile.destroy');

    // Foto de perfil del usuario
    Route::post('settings/profile/foto', [ProfileController::class, 'updateFoto'])->name('profile.foto.update');
    Route::delete('settings/profile/foto', [ProfileController::class, 'destroyFoto'])->name('profile.foto.destroy');

    Route::get('settings/password', [PasswordController::class, 'edit'])->name('password.edit');

    Route::put('settings/password', [PasswordController::class, 'update'])
        ->middleware('throttle:6,1')
        ->name('password.update');

    Route::get('settings/appearance', function () {
        return Inertia::render('settings/appearance');
    })->name('appearance');

    // ✅ RUTAS DE CONFIGURACIÓN DE EMPRESA
    Route::get('settings/empresa', [SettingsEmpresaController::class, 'edit'])
        ->middleware('permission:empresas.edit')
        ->name('empresa.edit');

    Route::patch('settings/empresa', [SettingsEmpresaController::class, 'update'])
        ->middleware('permission:empresas.edit')
        ->name('empresa.update');
});
