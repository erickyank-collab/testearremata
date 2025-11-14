/**
 * @class ViabilityCalculator
 * @description Calculates the viability of a real estate auction purchase based on various costs and projections.
 */
class ViabilityCalculator {

    /**
     * Private helper method to round a number to two decimal places for financial calculations.
     * @param {number} value - The number to round.
     * @returns {number} The rounded number.
     */
    _round(value) {
        // Using Number.EPSILON ensures more accurate rounding for floating-point numbers.
        return Math.round((value + Number.EPSILON) * 100) / 100;
    }

    /**
     * Private helper method to calculate the initial base investment.
     * @param {object} data - The input data object.
     * @returns {number} The total base investment.
     */
    _calculateInvestmentBase(data) {
        const {
            valorArrematado = 0, // This is the base for the percentage
            assessoria = 0, // This is now a percentage
            itbi = 0,
            custosCartorarios = 0,
            reforma = 0,
            debitosPendentes = 0
        } = data;

        // Calculate the advisory fee as a percentage of the auction value
        const valorAssessoria = this._round((valorArrematado * assessoria) / 100);

        return this._round(
            valorArrematado + valorAssessoria + itbi + custosCartorarios + reforma + debitosPendentes
        );
    }

    /**
     * Private helper method to calculate projections for a given period (in months).
     * @param {number} months - The number of months for the projection (e.g., 6 or 12).
     * @param {object} data - The input data object.
     * @param {number} investimentoBase - The pre-calculated base investment.
     * @param {number} corretagem - The pre-calculated brokerage fee.
     * @returns {object} An object containing the projection results.
     */
    _calculateProjection(months, data, investimentoBase, corretagem) {
        const {
            condominioMensal = 0,
            iptuAnual = 0,
            taxaSeguroCaixa = 0,
            valorVendaFinal = 0,
            aliquotaIRGC = 0
        } = data;

        const custosPeriodo = this._round(
            (condominioMensal * months) + (iptuAnual * (months / 12)) + taxaSeguroCaixa
        );

        const investimentoTotal = this._round(investimentoBase + custosPeriodo);

        const resultadoBruto = this._round(
            valorVendaFinal - corretagem - investimentoTotal
        );

        const resultadoLiquido = this._round(
            resultadoBruto * (1 - aliquotaIRGC)
        );

        // Avoid division by zero
        const roiLiquido = investimentoTotal > 0
            ? this._round((resultadoLiquido / investimentoTotal) * 100)
            : 0;

        return {
            custosPeriodo,
            investimentoTotal,
            resultadoBruto,
            resultadoLiquido,
            roiLiquido
        };
    }

    /**
     * Main method to perform the complete viability calculation.
     * @param {object} inputData - An object containing all necessary input values.
     * @returns {object} A structured object with common calculations and projections for 6 and 12 months.
     */
    calculateViability(inputData) {
        const investimentoBase = this._calculateInvestmentBase(inputData);
        // Also calculate the advisory fee value to return it in the results
        const valorAssessoria = this._round((inputData.valorArrematado * inputData.assessoria) / 100);
        const corretagem = this._round(inputData.valorVendaFinal * 0.06);

        const projection6Months = this._calculateProjection(6, inputData, investimentoBase, corretagem);
        const projection12Months = this._calculateProjection(12, inputData, investimentoBase, corretagem);

        return {
            common: {
                investimentoBase,
                corretagem,
                valorAssessoria
            },
            projection6Months,
            projection12Months
        };
    }
}

export default ViabilityCalculator;

/*
// =================================================================
// EXAMPLE USAGE (for demonstration purposes)
// You can run this file with `node ViabilityCalculator.js` to see the output.
// =================================================================

if (require.main === module) {
    const calculator = new ViabilityCalculator();

    const exampleInput = {
        valorArrematado: 200000,
        assessoria: 10000,
        itbi: 6000,
        custosCartorarios: 2000,
        reforma: 15000,
        debitosPendentes: 5000,
        valorVendaFinal: 300000,
        condominioMensal: 500,
        iptuAnual: 1200,
        taxaSeguroCaixa: 800,
        aliquotaIRGC: 0.15 // 15%
    };

    const results = calculator.calculateViability(exampleInput);

    console.log("--- Análise de Viabilidade de Arremate ---");
    console.log("\nDados de Entrada:");
    console.table(exampleInput);

    console.log("\nResultados Calculados:");
    console.log("Investimento Base: R$", results.common.investimentoBase.toFixed(2));
    console.log("Corretagem (6%): R$", results.common.corretagem.toFixed(2));

    console.log("\n--- Projeção para 06 Meses ---");
    console.table(results.projection6Months);

    console.log("\n--- Projeção para 12 Meses ---");
    console.table(results.projection12Months);
}
*/