<?php

namespace App\Http\Controllers;

use App\Http\Traits\SimpleCrudController;
use App\Models\TipoOperacionCaja;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;
use Inertia\Response;

/**
 * TipoOperacionCajaController - CRUD de Tipos de Operación de Caja
 *
 * ✅ Usa SimpleCrudController trait
 */
class TipoOperacionCajaController extends Controller
{
    use SimpleCrudController;

    /**
     * Retorna el modelo a usar
     */
    protected function getModel(): string
    {
        return TipoOperacionCaja::class;
    }

    /**
     * Retorna el nombre de las rutas
     */
    protected function getRouteName(): string
    {
        return 'tipo-operacion-caja';
    }

    /**
     * Retorna el path de las vistas
     */
    protected function getViewPath(): string
    {
        return 'admin/tipo-operacion-caja';
    }

    /**
     * Retorna el nombre del recurso
     */
    protected function getResourceName(): string
    {
        return 'tipo-operacion-caja';
    }

    /**
     * Retorna las reglas de validación
     */
    protected function getValidationRules(): array
    {
        $id = request()->route('tipo_operacion_caja');

        return [
            'codigo' => ['required', 'string', 'max:50', Rule::unique('tipo_operacion_caja', 'codigo')->ignore($id)],
            'nombre' => ['required', 'string', 'max:255'],
            'descripcion' => ['nullable', 'string'],
            'direccion' => ['nullable', Rule::in(self::DIRECCIONES)],
            'activo' => ['boolean'],
        ];
    }

    private const DIRECCIONES = ['ENTRADA', 'SALIDA', 'AJUSTE', 'ESPECIAL'];

    public function edit($id): Response
    {
        $item = TipoOperacionCaja::withCount('movimientos')->findOrFail($id);

        return inertia($this->getViewPath() . '/form', [
            $this->getSingularResourceName() => $item,
        ]);
    }

    /**
     * El sistema busca varios tipos por código (VENTA, APERTURA, VUELTO…): si el tipo ya tiene
     * movimientos, el código no se puede cambiar.
     */
    public function update(Request $request, $id): RedirectResponse
    {
        $item = TipoOperacionCaja::withCount('movimientos')->findOrFail($id);
        $data = $request->validate($this->getValidationRules());

        if ($item->movimientos_count > 0 && $data['codigo'] !== $item->codigo) {
            return back()->withErrors(['codigo' => 'No se puede cambiar el código: este tipo ya tiene movimientos de caja.']);
        }

        $item->update($data);

        return $this->redirectToIndexWithSuccess('actualizada');
    }

    /**
     * Sobrescribir para pasar datos en el formato esperado por el componente
     */
    public function index(Request $request): Response
    {
        $q = trim((string) ($request->input('search') ?? $request->input('q') ?? ''));
        // ENTRADA | SALIDA | AJUSTE | ESPECIAL | SIN (sin dirección asignada)
        $direccion = trim((string) ($request->input('direccion') ?? ''));

        $query = TipoOperacionCaja::query()
            ->withCount('movimientos')
            ->when($q !== '', fn ($query) => $query->searchByName($q))
            ->when($direccion === 'SIN', fn ($query) => $query->where(fn ($w) => $w->whereNull('direccion')->orWhere('direccion', '')))
            ->when($direccion !== '' && $direccion !== 'SIN', fn ($query) => $query->where('direccion', $direccion));

        $paginated = $query->orderBy('direccion')->orderBy('nombre')
            ->paginate(25)
            ->withQueryString();

        // Cantidad por dirección (sin filtros) para el selector de dirección
        $porDireccion = TipoOperacionCaja::query()
            ->selectRaw("COALESCE(NULLIF(direccion, ''), 'SIN') as dir, count(*) as total")
            ->groupBy('dir')
            ->pluck('total', 'dir');

        return inertia($this->getViewPath() . '/index', [
            $this->getResourceName() => $paginated->items(),
            'pagination' => [
                'total' => $paginated->total(),
                'count' => $paginated->count(),
                'per_page' => $paginated->perPage(),
                'current_page' => $paginated->currentPage(),
                'from' => $paginated->firstItem(),
                'to' => $paginated->lastItem(),
                'links' => $paginated->linkCollection()->toArray(),
            ],
            'conteo_direccion' => $porDireccion,
            'filters' => ['q' => $q, 'direccion' => $direccion],
        ]);
    }
}
