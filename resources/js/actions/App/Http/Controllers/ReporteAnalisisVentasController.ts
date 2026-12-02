import { queryParams, type RouteQueryOptions, type RouteDefinition, type RouteFormDefinition } from './../../../../wayfinder'
/**
* @see \App\Http\Controllers\ReporteAnalisisVentasController::index
 * @see app/Http/Controllers/ReporteAnalisisVentasController.php:26
 * @route '/reportes/ventas/analisis'
 */
export const index = (options?: RouteQueryOptions): RouteDefinition<'get'> => ({
    url: index.url(options),
    method: 'get',
})

index.definition = {
    methods: ["get","head"],
    url: '/reportes/ventas/analisis',
} satisfies RouteDefinition<["get","head"]>

/**
* @see \App\Http\Controllers\ReporteAnalisisVentasController::index
 * @see app/Http/Controllers/ReporteAnalisisVentasController.php:26
 * @route '/reportes/ventas/analisis'
 */
index.url = (options?: RouteQueryOptions) => {
    return index.definition.url + queryParams(options)
}

/**
* @see \App\Http\Controllers\ReporteAnalisisVentasController::index
 * @see app/Http/Controllers/ReporteAnalisisVentasController.php:26
 * @route '/reportes/ventas/analisis'
 */
index.get = (options?: RouteQueryOptions): RouteDefinition<'get'> => ({
    url: index.url(options),
    method: 'get',
})
/**
* @see \App\Http\Controllers\ReporteAnalisisVentasController::index
 * @see app/Http/Controllers/ReporteAnalisisVentasController.php:26
 * @route '/reportes/ventas/analisis'
 */
index.head = (options?: RouteQueryOptions): RouteDefinition<'head'> => ({
    url: index.url(options),
    method: 'head',
})

    /**
* @see \App\Http\Controllers\ReporteAnalisisVentasController::index
 * @see app/Http/Controllers/ReporteAnalisisVentasController.php:26
 * @route '/reportes/ventas/analisis'
 */
    const indexForm = (options?: RouteQueryOptions): RouteFormDefinition<'get'> => ({
        action: index.url(options),
        method: 'get',
    })

            /**
* @see \App\Http\Controllers\ReporteAnalisisVentasController::index
 * @see app/Http/Controllers/ReporteAnalisisVentasController.php:26
 * @route '/reportes/ventas/analisis'
 */
        indexForm.get = (options?: RouteQueryOptions): RouteFormDefinition<'get'> => ({
            action: index.url(options),
            method: 'get',
        })
            /**
* @see \App\Http\Controllers\ReporteAnalisisVentasController::index
 * @see app/Http/Controllers/ReporteAnalisisVentasController.php:26
 * @route '/reportes/ventas/analisis'
 */
        indexForm.head = (options?: RouteQueryOptions): RouteFormDefinition<'get'> => ({
            action: index.url({
                        [options?.mergeQuery ? 'mergeQuery' : 'query']: {
                            _method: 'HEAD',
                            ...(options?.query ?? options?.mergeQuery ?? {}),
                        }
                    }),
            method: 'get',
        })
    
    index.form = indexForm
/**
* @see \App\Http\Controllers\ReporteAnalisisVentasController::pdf
 * @see app/Http/Controllers/ReporteAnalisisVentasController.php:40
 * @route '/reportes/ventas/analisis/pdf'
 */
export const pdf = (options?: RouteQueryOptions): RouteDefinition<'get'> => ({
    url: pdf.url(options),
    method: 'get',
})

pdf.definition = {
    methods: ["get","head"],
    url: '/reportes/ventas/analisis/pdf',
} satisfies RouteDefinition<["get","head"]>

/**
* @see \App\Http\Controllers\ReporteAnalisisVentasController::pdf
 * @see app/Http/Controllers/ReporteAnalisisVentasController.php:40
 * @route '/reportes/ventas/analisis/pdf'
 */
pdf.url = (options?: RouteQueryOptions) => {
    return pdf.definition.url + queryParams(options)
}

/**
* @see \App\Http\Controllers\ReporteAnalisisVentasController::pdf
 * @see app/Http/Controllers/ReporteAnalisisVentasController.php:40
 * @route '/reportes/ventas/analisis/pdf'
 */
pdf.get = (options?: RouteQueryOptions): RouteDefinition<'get'> => ({
    url: pdf.url(options),
    method: 'get',
})
/**
* @see \App\Http\Controllers\ReporteAnalisisVentasController::pdf
 * @see app/Http/Controllers/ReporteAnalisisVentasController.php:40
 * @route '/reportes/ventas/analisis/pdf'
 */
pdf.head = (options?: RouteQueryOptions): RouteDefinition<'head'> => ({
    url: pdf.url(options),
    method: 'head',
})

    /**
* @see \App\Http\Controllers\ReporteAnalisisVentasController::pdf
 * @see app/Http/Controllers/ReporteAnalisisVentasController.php:40
 * @route '/reportes/ventas/analisis/pdf'
 */
    const pdfForm = (options?: RouteQueryOptions): RouteFormDefinition<'get'> => ({
        action: pdf.url(options),
        method: 'get',
    })

            /**
* @see \App\Http\Controllers\ReporteAnalisisVentasController::pdf
 * @see app/Http/Controllers/ReporteAnalisisVentasController.php:40
 * @route '/reportes/ventas/analisis/pdf'
 */
        pdfForm.get = (options?: RouteQueryOptions): RouteFormDefinition<'get'> => ({
            action: pdf.url(options),
            method: 'get',
        })
            /**
* @see \App\Http\Controllers\ReporteAnalisisVentasController::pdf
 * @see app/Http/Controllers/ReporteAnalisisVentasController.php:40
 * @route '/reportes/ventas/analisis/pdf'
 */
        pdfForm.head = (options?: RouteQueryOptions): RouteFormDefinition<'get'> => ({
            action: pdf.url({
                        [options?.mergeQuery ? 'mergeQuery' : 'query']: {
                            _method: 'HEAD',
                            ...(options?.query ?? options?.mergeQuery ?? {}),
                        }
                    }),
            method: 'get',
        })
    
    pdf.form = pdfForm
const ReporteAnalisisVentasController = { index, pdf }

export default ReporteAnalisisVentasController