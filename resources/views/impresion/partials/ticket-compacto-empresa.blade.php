{{-- Cabecera de empresa del ticket compacto: logo, nombre y NIT · dirección · teléfono en una línea --}}
    <div class="empresa">
        @if(!empty($logo_footer_base64))
            <img src="{{ $logo_footer_base64 }}" alt="{{ $empresa->nombre_comercial }}"><br>
        @endif
        <div class="nombre">{{ $empresa->nombre_comercial }}</div>
        @php
            $infoEmpresa = collect([
                $empresa->nit ? 'NIT ' . $empresa->nit : null,
                $empresa->direccion,
                $empresa->telefono ? 'Tel. ' . $empresa->telefono : null,
            ])->filter()->implode(' · ');
        @endphp
        @if($infoEmpresa)<div class="info">{{ $infoEmpresa }}</div>@endif
    </div>

